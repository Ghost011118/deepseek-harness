import { useEffect, useState, type ReactNode } from 'react'
import type {
  PluginGovernorRestoreReceipt,
  PluginGovernorSnapshot,
  PluginGovernorTrial,
} from '@deepseek-ai/dsh-host-plugin-governor/types'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './PluginGovernorSettingsTab.module.css'

export interface PluginGovernorSettingsTabInjected {
  governor: () => Promise<PluginGovernorSnapshot>
  saveGovernor: (governor: PluginGovernorSnapshot['governor']) => Promise<PluginGovernorSnapshot>
  governorHistory?: () => Promise<readonly PluginGovernorTrial[]>
  restoreGovernor?: () => Promise<PluginGovernorRestoreReceipt>
}

export type PluginGovernorSettingsTabProps =
  PropsRuntime<'settings.plugins.tab'>
  & PropsLocale<'settings.pluginGovernor'>
  & InjectFace<PluginGovernorSettingsTabInjected>

function localPluginSummary(moduleName: string): string {
  const name = moduleName.replace(/^@[^/]+\//, '').replace(/^(?:cordis|dsh):/, '')
  const words = name.toLowerCase()
  if (words.includes('browser')) return '提供浏览器访问与网页操作能力'
  if (words.includes('mcp')) return '连接并调用外部 MCP 工具服务'
  if (words.includes('search')) return '提供搜索与信息检索能力'
  if (words.includes('locale') || words.includes('i18n')) return '提供界面语言与本地化能力'
  if (words.includes('plugin') || words.includes('loader')) return '负责插件加载与生命周期管理'
  if (words.includes('memory')) return '提供会话记忆与上下文能力'
  return `提供 ${name.slice(0, 16)} 相关功能`
}

/** Profile-governor UI registered as its own Settings tab. */
export function PluginGovernorSettingsTab({
  governor, saveGovernor, governorHistory, restoreGovernor, t,
}: PluginGovernorSettingsTabProps): ReactNode {
  const [snapshot, setSnapshot] = useState<PluginGovernorSnapshot>()
  const [deny, setDeny] = useState<Set<string>>(new Set())
  const [whitelist, setWhitelist] = useState<Set<string>>(new Set())
  const [priorities, setPriorities] = useState<Map<string, 0 | 1 | 2 | 3>>(new Map())
  const [exclusive, setExclusive] = useState('')
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [history, setHistory] = useState<readonly PluginGovernorTrial[]>([])

  useEffect(() => {
    let current = true
    void governor().then((value) => {
      if (!current) return
      setSnapshot(value)
      setDeny(new Set(value.governor?.deny ?? []))
      setWhitelist(new Set(value.governor?.whitelist ?? []))
      setPriorities(new Map(value.entries.map(entry => [entry.entryId as string, entry.priority])))
      setExclusive((value.governor?.exclusive ?? []).map(group => group.join(', ')).join('\n'))
    }, () => { if (current) setFailed(true) })
    return () => { current = false }
  }, [governor])
  useEffect(() => {
    if (governorHistory !== undefined) void governorHistory().then(setHistory, () => {})
  }, [governorHistory])

  if (snapshot === undefined) return <p className={css.status}>{failed ? t('error') : t('loading')}</p>
  const toggle = (id: string): void => setDeny((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const toggleWhitelist = (id: string): void => setWhitelist((current) => {
    const next = new Set(current)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })
  const setPriority = (id: string, value: string): void => setPriorities((current) => {
    const next = new Map(current)
    next.set(id, Number(value) as 0 | 1 | 2 | 3)
    return next
  })
  const save = async (): Promise<void> => {
    setSaving(true)
    setFailed(false)
    try {
      const groups = exclusive.split('\n')
        .map(row => row.split(',').map(id => id.trim()).filter(Boolean))
        .filter(group => group.length > 0)
      const value = await saveGovernor({
        ...snapshot.governor?.allow === undefined ? {} : { allow: snapshot.governor.allow },
        ...whitelist.size === 0 ? {} : { whitelist: [...whitelist] },
        deny: [...deny].filter(id => !whitelist.has(id)),
        priorities: Object.fromEntries(priorities),
        ...groups.length === 0 ? {} : { exclusive: groups },
      })
      setSnapshot(value)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }
  const whiteListedEntries = snapshot.entries.filter(entry => whitelist.has(entry.entryId))
  const ordinaryEntries = snapshot.entries.filter(entry => !whitelist.has(entry.entryId))
  const entryCard = (entry: PluginGovernorSnapshot['entries'][number], inWhitelist: boolean): ReactNode => (
    <li key={entry.entryId}>
      <div className={css.pluginHead}>
        <span>
          <strong>{localPluginSummary(entry.moduleName)}</strong>
          <small>{inWhitelist ? t('whitelistTag') : deny.has(entry.entryId) ? t('disabledTag') : t('enabledTag')} · {t('priorityLabel')} <select aria-label={`${entry.moduleName} ${t('priorityLabel')}`} value={priorities.get(entry.entryId) ?? entry.priority} onChange={(event) => { setPriority(entry.entryId, event.target.value) }}><option value="0">P0</option><option value="1">P1</option><option value="2">P2</option><option value="3">P3</option></select></small>
        </span>
        {inWhitelist ? null : <input aria-label={entry.moduleName} type="checkbox" checked={!deny.has(entry.entryId)} onChange={() => { toggle(entry.entryId) }} />}
      </div>
      <label className={css.whitelist}>
        <span>{inWhitelist ? t('removeWhitelist') : t('whitelistLabel')}<small>{t('whitelistHint')}</small></span>
        <input aria-label={`${entry.moduleName} ${inWhitelist ? t('removeWhitelist') : t('whitelistLabel')}`} type="checkbox" checked={inWhitelist} onChange={() => { toggleWhitelist(entry.entryId) }} />
      </label>
      <details className={css.entryDetails}><summary>{t('advanced')}</summary><code>{t('advancedId')}: {entry.entryId}</code><code>{t('moduleName')}: {entry.moduleName}</code></details>
    </li>
  )
  return <div className={css.section}>
    <header className={css.header}><strong>{t('governorTitle')}</strong><p className={css.hint}>{t('governorHint')}</p></header>
    {whiteListedEntries.length > 0 ? <section className={css.listSection}><h2>{t('whitelistSection')}</h2><ul className={css.entries}>{whiteListedEntries.map(entry => entryCard(entry, true))}</ul></section> : null}
    <section className={css.listSection}><h2>{t('ordinarySection')}</h2><ul className={css.entries}>{ordinaryEntries.map(entry => entryCard(entry, false))}</ul></section>
    <details><summary>{t('exclusiveGroups')}</summary><textarea aria-label={t('exclusiveGroups')} value={exclusive} placeholder={t('exclusivePlaceholder')} onChange={(event) => { setExclusive(event.target.value) }} /></details>
    {failed ? <p role="alert" className={css.error}>{t('saveFailed')}</p> : null}
    <p className={css.restart}>{t('restartRequired')}</p>
    {history.length > 0 ? <p className={css.restart}>{t('lastTrial')}: {history.at(-1)?.result ?? t('unknown')}</p> : null}
    {history.length > 0 && restoreGovernor !== undefined ? <button type="button" disabled={saving} onClick={() => { setSaving(true); setFailed(false); void restoreGovernor().catch(() => { setFailed(true) }).finally(() => { setSaving(false) }) }}>{t('restorePrevious')}</button> : null}
    <button type="button" disabled={saving} onClick={() => { void save() }}>{t(saving ? 'saving' : 'trialApply')}</button>
  </div>
}
