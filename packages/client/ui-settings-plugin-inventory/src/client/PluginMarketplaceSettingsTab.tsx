import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { PluginMarketplaceSnapshot } from '@deepseek-ai/dsh-host-plugin-inventory/types'
import {
  IconDownloadOutline16,
  IconSearchOutline16,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './PluginMarketplaceSettingsTab.module.css'

/** Browser projection of the Host-owned marketplace contract. */
export type MarketplaceSnapshot = PluginMarketplaceSnapshot
export type MarketplacePlugin = MarketplaceSnapshot['entries'][number]
export type MarketplaceCategory = MarketplaceSnapshot['categories'][number]

/** Registration-side operations consumed by the marketplace tab. */
export interface PluginMarketplaceSettingsTabInjected {
  /** Consume the eager login refresh cached by the browser plugin. */
  marketplace: () => Promise<MarketplaceSnapshot>
  /** Explicitly retry a failed registry refresh. */
  retryMarketplace: () => Promise<MarketplaceSnapshot>
  install: (pluginId: MarketplacePlugin['pluginId'], catalogRevision: string) => Promise<void>
  describeGitHubCredential: () => Promise<{ readonly configured: boolean; readonly writable: boolean }>
  setGitHubCredential: (token: string) => Promise<void>
  viewerStars: () => Promise<readonly MarketplacePlugin['pluginId'][]>
  setStar: (pluginId: MarketplacePlugin['pluginId'], starred: boolean) => Promise<void>
}

/** Full component props assembled by the Settings slot renderer. */
export type PluginMarketplaceSettingsTabProps =
  PropsRuntime<'settings.plugins.tab'>
  & PropsLocale<'settings.pluginInventory'>
  & InjectFace<PluginMarketplaceSettingsTabInjected>

type ViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: MarketplaceSnapshot }

type SortMode = 'stars' | 'hot' | 'updated' | 'match'

const CAPABILITY_ALIASES = [
  ['搜索', '查找', '检索', 'search', 'find', 'research', 'web', 'browser'],
  ['代码', '编程', '开发', 'code', 'coding', 'developer', 'programming'],
  ['文件', '文档', 'file', 'document', 'pdf', 'word'],
  ['图片', '图像', 'image', 'photo', 'visual'],
  ['数据', '数据库', 'data', 'database', 'sql'],
  ['安全', '风险', '权限', 'security', 'risk', 'permission'],
  ['记忆', '上下文', 'memory', 'context'],
  ['终端', '命令', 'shell', 'terminal', 'command'],
  ['自动化', '定时', 'automation', 'schedule', 'workflow'],
  ['github', 'git', '仓库', 'repository'],
] as const

const normalized = (value: string): string => value.normalize('NFKC').toLocaleLowerCase()

/** Stable local-only relevance score; it never calls a model or a network endpoint. */
export function requirementScore(
  entry: MarketplacePlugin,
  category: MarketplaceCategory | undefined,
  requirement: string,
): number {
  const need = normalized(requirement.trim())
  if (need.length === 0) return 0
  const title = normalized(`${entry.name} ${entry.packageName}`)
  const categoryText = normalized(`${category?.zh ?? ''} ${category?.en ?? ''}`)
  const description = normalized(`${entry.description.zh} ${entry.description.en}`)
  const rest = normalized(`${entry.owner} ${entry.repository}`)
  const haystack = `${title} ${categoryText} ${description} ${rest}`
  let score = haystack.includes(need) ? 50 : 0
  const wordTokens = need.match(/[a-z0-9][a-z0-9-]+/gu) ?? []
  const han = [...need.matchAll(/[\p{Script=Han}]+/gu)].flatMap((match) => {
    const phrase = match[0]
    return [
      phrase,
      ...Array.from(phrase),
      ...Array.from(
        { length: Math.max(0, phrase.length - 1) },
        (_, index) => phrase.slice(index, index + 2),
      ),
    ]
  })
  for (const token of new Set([...wordTokens, ...han])) {
    if (title.includes(token)) score += 12
    if (categoryText.includes(token)) score += 8
    if (description.includes(token)) score += 5
    if (rest.includes(token)) score += 2
  }
  for (const aliases of CAPABILITY_ALIASES) {
    if (!aliases.some(alias => need.includes(alias))) continue
    score += aliases.filter(alias => haystack.includes(alias)).length * 6
  }
  return score
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.trim().length > 0 ? error.message : 'unknown error'
}

function numberLabel(value: number | null): string {
  if (value === null) return '—'
  return new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

/** Descending metric order with unpublished values consistently placed last. */
function compareMetric(left: number | null, right: number | null): number {
  if (left === null) return right === null ? 0 : 1
  if (right === null) return -1
  return right - left
}

/** Marketplace discovery, installation, and explicitly user-triggered GitHub starring. */
export function PluginMarketplaceSettingsTab(props: PluginMarketplaceSettingsTabProps): ReactNode {
  const {
    marketplace, retryMarketplace, install, describeGitHubCredential,
    setGitHubCredential, viewerStars, setStar, t,
  } = props
  const [request, setRequest] = useState(0)
  const [state, setState] = useState<ViewState>({ status: 'loading' })
  const [query, setQuery] = useState('')
  const [categoryId, setCategoryId] = useState('all')
  const [sort, setSort] = useState<SortMode>('stars')
  const [needDraft, setNeedDraft] = useState('')
  const [requirement, setRequirement] = useState('')
  const [installTarget, setInstallTarget] = useState<MarketplacePlugin | null>(null)
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set())
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({})
  const [viewerStarred, setViewerStarred] = useState<ReadonlySet<string>>(() => new Set())
  const [githubConnected, setGitHubConnected] = useState(false)
  const [connectionTarget, setConnectionTarget] = useState<{
    pluginId: MarketplacePlugin['pluginId']
    starred: boolean
  } | null>(null)
  const [token, setToken] = useState('')
  const [connectionBusy, setConnectionBusy] = useState(false)
  const [connectionError, setConnectionError] = useState<string>()

  useEffect(() => {
    let current = true
    const read = request === 0 ? marketplace : retryMarketplace
    void Promise.resolve().then(() => read()).then(
      (snapshot) => { if (current) setState({ status: 'ready', snapshot }) },
      () => { if (current) setState({ status: 'error' }) },
    )
    return () => { current = false }
  }, [marketplace, request, retryMarketplace])

  const categoryById = useMemo(
    () => new Map(state.status === 'ready' ? state.snapshot.categories.map(category => [category.id, category]) : []),
    [state],
  )
  const locale = t('localeCode') === 'zh' ? 'zh' : 'en'
  const rows = useMemo(() => {
    if (state.status !== 'ready') return []
    const text = normalized(query.trim())
    return state.snapshot.entries
      .filter(entry => categoryId === 'all' || entry.categoryId === categoryId)
      .filter((entry) => {
        if (text.length === 0) return true
        const category = categoryById.get(entry.categoryId)
        return normalized([
          entry.name, entry.owner, entry.repository, entry.packageName,
          entry.description.zh, entry.description.en, category?.zh ?? '', category?.en ?? '',
        ].join(' ')).includes(text)
      })
      .map(entry => ({ entry, relevance: requirementScore(entry, categoryById.get(entry.categoryId), requirement) }))
      .sort((left, right) => {
        let difference: number
        switch (sort) {
          case 'stars': difference = compareMetric(left.entry.stars, right.entry.stars); break
          case 'hot': difference = right.entry.hotScore - left.entry.hotScore; break
          case 'updated': {
            const rightUpdated = right.entry.updatedAt === null ? 0 : Date.parse(right.entry.updatedAt)
            const leftUpdated = left.entry.updatedAt === null ? 0 : Date.parse(left.entry.updatedAt)
            difference = rightUpdated - leftUpdated
            break
          }
          case 'match': difference = right.relevance - left.relevance; break
        }
        return Number.isNaN(difference) || difference === 0
          ? left.entry.pluginId.localeCompare(right.entry.pluginId)
          : difference
      })
  }, [categoryById, categoryId, query, requirement, sort, state])

  const begin = (pluginId: MarketplacePlugin['pluginId']): void => {
    setErrors((current) => {
      return Object.fromEntries(Object.entries(current).filter(([key]) => key !== pluginId))
    })
    setPending(current => new Set([...current, pluginId]))
  }
  const finish = (pluginId: MarketplacePlugin['pluginId']): void => {
    setPending((current) => {
      const next = new Set(current)
      next.delete(pluginId)
      return next
    })
  }
  const fail = (pluginId: MarketplacePlugin['pluginId'], error: unknown): void => {
    setErrors(current => ({ ...current, [pluginId]: messageOf(error) }))
  }

  const confirmInstall = async (): Promise<void> => {
    const target = installTarget
    if (target === null) return
    setInstallTarget(null)
    begin(target.pluginId)
    try {
      if (state.status !== 'ready') throw new Error('marketplace catalog is not ready')
      await install(target.pluginId, state.snapshot.catalogRevision)
      setState(current => current.status !== 'ready' ? current : ({
        status: 'ready',
        snapshot: {
          ...current.snapshot,
          entries: current.snapshot.entries.map(entry => entry.pluginId === target.pluginId
            ? { ...entry, installed: true }
            : entry),
        },
      }))
    } catch (error) {
      fail(target.pluginId, error)
    } finally {
      finish(target.pluginId)
    }
  }

  const commitStar = async (pluginId: MarketplacePlugin['pluginId'], starred: boolean): Promise<void> => {
    await setStar(pluginId, starred)
    setViewerStarred((current) => {
      const next = new Set(current)
      if (starred) next.add(pluginId)
      else next.delete(pluginId)
      return next
    })
  }

  const clickStar = async (pluginId: MarketplacePlugin['pluginId']): Promise<void> => {
    const starred = !viewerStarred.has(pluginId)
    begin(pluginId)
    try {
      if (!githubConnected) {
        const credential = await describeGitHubCredential()
        if (!credential.configured) {
          if (!credential.writable) throw new Error(t('githubCredentialLocked'))
          setConnectionTarget({ pluginId, starred })
          setConnectionError(undefined)
          return
        }
        const synced = await viewerStars()
        setViewerStarred(new Set(synced))
        setGitHubConnected(true)
      }
      await commitStar(pluginId, starred)
    } catch (error) {
      fail(pluginId, error)
    } finally {
      finish(pluginId)
    }
  }

  const connectGitHub = async (): Promise<void> => {
    const target = connectionTarget
    if (target === null || token.trim().length === 0) return
    setConnectionBusy(true)
    setConnectionError(undefined)
    begin(target.pluginId)
    try {
      await setGitHubCredential(token.trim())
      const synced = await viewerStars()
      setViewerStarred(new Set(synced))
      setGitHubConnected(true)
      await commitStar(target.pluginId, target.starred)
      setConnectionTarget(null)
      setToken('')
    } catch (error) {
      setConnectionError(messageOf(error))
      fail(target.pluginId, error)
    } finally {
      setConnectionBusy(false)
      finish(target.pluginId)
    }
  }

  const retry = (): void => {
    setState({ status: 'loading' })
    setRequest(value => value + 1)
  }

  return (
    <div className={css.section} aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <p className={css.status}>{t('marketplaceLoading')}</p> : null}
      {state.status === 'error' ? (
        <div className={css.failure}>
          <p role="alert">{t('marketplaceError')}</p>
          <button type="button" onClick={retry}>{t('retry')}</button>
        </div>
      ) : null}
      {state.status === 'ready' ? (
        <>
          <header className={css.hero}>
            <div>
              <h3>{t('marketplaceTitle')}</h3>
              <p>{t('marketplaceHint')}</p>
            </div>
            {state.snapshot.stale ? <span className={css.stale}>{t('marketplaceStale')}</span> : null}
          </header>

          <section className={css.needFinder} aria-label={t('needTitle')}>
            <div>
              <strong>{t('needTitle')}</strong>
              <span>{t('needHint')}</span>
            </div>
            <div className={css.needInput}>
              <input
                type="text"
                value={needDraft}
                aria-label={t('needInput')}
                placeholder={t('needPlaceholder')}
                onChange={(event) => { setNeedDraft(event.currentTarget.value) }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  setRequirement(needDraft.trim())
                  setSort('match')
                }}
              />
              <button
                type="button"
                disabled={needDraft.trim().length === 0}
                onClick={() => {
                  setRequirement(needDraft.trim())
                  setSort('match')
                }}
              >{t('findPlugins')}</button>
            </div>
            {requirement.length > 0 ? (
              <button className={css.clearNeed} type="button" onClick={() => {
                setNeedDraft('')
                setRequirement('')
                setSort('stars')
              }}>{t('clearNeed')}</button>
            ) : null}
          </section>

          <div className={css.toolbar}>
            <label className={css.search}>
              <IconSearchOutline16 aria-hidden="true" />
              <input
                type="search"
                value={query}
                placeholder={t('marketplaceSearch')}
                aria-label={t('marketplaceSearch')}
                onChange={(event) => { setQuery(event.currentTarget.value) }}
              />
            </label>
            <label className={css.selectLabel}>
              <span>{t('category')}</span>
              <select value={categoryId} onChange={(event) => { setCategoryId(event.currentTarget.value) }}>
                <option value="all">{t('allCategories')}</option>
                {state.snapshot.categories.map(category => (
                  <option key={category.id} value={category.id}>{category[locale]}</option>
                ))}
              </select>
            </label>
            <label className={css.selectLabel}>
              <span>{t('sortBy')}</span>
              <select value={sort} onChange={(event) => { setSort(event.currentTarget.value as SortMode) }}>
                <option value="stars">{t('sortStars')}</option>
                <option value="hot">{t('sortHot')}</option>
                <option value="updated">{t('sortUpdated')}</option>
                {requirement.length > 0 ? <option value="match">{t('sortMatch')}</option> : null}
              </select>
            </label>
          </div>

          <div className={css.catalogHeading}>
            <h3>{t('marketplaceCatalog')}</h3>
            <span data-marketplace-count={rows.length}>{rows.length}</span>
          </div>
          {state.snapshot.entries.length === 0 ? <p className={css.status}>{t('marketplaceEmpty')}</p> : null}
          {state.snapshot.entries.length > 0 && rows.length === 0
            ? <p className={css.status}>{t('marketplaceEmptySearch')}</p>
            : null}
          {rows.length > 0 ? (
            <ul className={css.cards}>
              {rows.map(({ entry, relevance }) => {
                const busy = pending.has(entry.pluginId)
                const starred = viewerStarred.has(entry.pluginId)
                const category = categoryById.get(entry.categoryId)
                return (
                  <li className={css.card} key={entry.pluginId} data-marketplace-plugin={entry.pluginId}>
                    <div className={css.cardHeader}>
                      <div>
                        <a href={entry.repositoryUrl} target="_blank" rel="noreferrer">{entry.name}</a>
                        <span>{entry.owner}</span>
                      </div>
                      <button
                        className={css.star}
                        type="button"
                        disabled={busy}
                        aria-pressed={starred}
                        aria-label={starred ? t('unstarPlugin') : t('starPlugin')}
                        onClick={() => { void clickStar(entry.pluginId) }}
                      >
                        <span aria-hidden="true">{starred ? '★' : '☆'}</span>
                        {numberLabel(entry.stars)}
                      </button>
                    </div>
                    <p className={css.description}>{entry.description[locale]}</p>
                    <div className={css.meta}>
                      {category === undefined ? null : <span>{category[locale]}</span>}
                      <span>{numberLabel(entry.downloads)} {t('downloads')}</span>
                      {sort === 'match' && requirement.length > 0
                        ? <span data-relevance={relevance}>{t('matchScore')} {relevance}</span>
                        : null}
                    </div>
                    <div className={css.cardFooter}>
                      <code>{entry.packageName}</code>
                      <button
                        type="button"
                        disabled={entry.installed || busy}
                        onClick={() => { setInstallTarget(entry) }}
                      >
                        <IconDownloadOutline16 aria-hidden="true" />
                        {busy ? t('actionPending') : entry.installed ? t('installed') : t('install')}
                      </button>
                    </div>
                    {errors[entry.pluginId] === undefined ? null : (
                      <p className={css.cardError} role="alert">{t('marketplaceActionFailed')} {errors[entry.pluginId]}</p>
                    )}
                  </li>
                )
              })}
            </ul>
          ) : null}
        </>
      ) : null}

      <Modal
        open={installTarget !== null}
        onClose={() => { setInstallTarget(null) }}
        title={t('installConfirmTitle')}
        closeLabel={t('cancel')}
        description={installTarget === null ? '' : `${t('installConfirmDescription')} ${installTarget.name}`}
        footer={(
          <div className={css.modalActions}>
            <button type="button" onClick={() => { setInstallTarget(null) }}>{t('cancel')}</button>
            <button type="button" onClick={() => { void confirmInstall() }}>{t('confirmInstall')}</button>
          </div>
        )}
      >
        {installTarget === null ? null : (
          <>
            <dl className={css.installDetails}>
              <div><dt>{t('installRepository')}</dt><dd>{installTarget.repository}</dd></div>
              <div><dt>{t('installPackage')}</dt><dd><code>{installTarget.packageName}</code></dd></div>
              <div>
                <dt>{t('installSource')}</dt>
                <dd>{t(installTarget.installation === 'npm' ? 'installSourceNpm' : 'installSourceGitHub')}</dd>
              </div>
            </dl>
            <p className={css.installRisk}>{t('installRisk')}</p>
          </>
        )}
      </Modal>

      <Modal
        open={connectionTarget !== null}
        onClose={() => {
          setConnectionTarget(null)
          setToken('')
          setConnectionError(undefined)
        }}
        title={t('connectGitHubTitle')}
        closeLabel={t('cancel')}
        description={t('connectGitHubDescription')}
        footer={(
          <div className={css.modalActions}>
            <button type="button" disabled={connectionBusy} onClick={() => {
              setConnectionTarget(null)
              setToken('')
              setConnectionError(undefined)
            }}>{t('notNow')}</button>
            <button
              type="button"
              disabled={connectionBusy || token.trim().length === 0}
              onClick={() => { void connectGitHub() }}
            >{connectionBusy ? t('connectingGitHub') : t('connectGitHub')}</button>
          </div>
        )}
      >
        <label className={css.tokenField}>
          <span>{t('githubToken')}</span>
          <input
            type="password"
            autoComplete="off"
            value={token}
            aria-label={t('githubToken')}
            placeholder={t('githubTokenPlaceholder')}
            disabled={connectionBusy}
            onChange={(event) => { setToken(event.currentTarget.value) }}
          />
        </label>
        <p className={css.connectionNote}>{t('githubOptionalNote')}</p>
        {connectionError === undefined ? null : <p className={css.cardError} role="alert">{connectionError}</p>}
      </Modal>
    </div>
  )
}
