/** Curated GitHub plugin catalog loading and normalization. */

import { mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'

import type {
  PluginMarketplaceCategory,
  PluginMarketplaceEntry,
  PluginMarketplaceId,
  PluginMarketplaceSnapshot,
  PluginMarketplaceText,
} from './types.ts'

/** Network and result bounds resolved by the Host plugin. */
export interface MarketplaceConfig {
  readonly registryUrl: string
  readonly githubApiUrl: string
  readonly githubTopic: string
  readonly registryRequestTimeoutMs: number
  readonly requestTimeoutMs: number
  readonly maxCatalogBytes: number
  readonly maxEntries: number
  readonly maxStarPages: number
}

interface RegistryDocument {
  readonly updated: string
  readonly categories: Record<string, PluginMarketplaceText>
  readonly plugins: readonly unknown[]
}

interface RegistryPlugin {
  readonly name: string
  readonly owner: string
  readonly url: string
  readonly category: string
  readonly description: PluginMarketplaceText
  readonly npm: string | null
  readonly stars: number | null
  readonly downloads: number | null
  readonly added: string
}

interface GithubSearchItem {
  readonly full_name: string
  readonly pushed_at: string
}

interface GithubCommit {
  readonly sha: string
}

/** Fetch and validate one bounded JSON response. */
async function fetchJson(
  url: string,
  init: RequestInit,
  config: MarketplaceConfig,
  timeoutMs = config.requestTimeoutMs,
): Promise<unknown> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`plugin marketplace request failed: ${response.status} ${response.statusText}`)
  const content = await response.text()
  if (Buffer.byteLength(content, 'utf8') > config.maxCatalogBytes) {
    throw new Error('plugin marketplace response exceeds the configured byte limit')
  }
  return JSON.parse(content) as unknown
}

function text(value: unknown): PluginMarketplaceText | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  if (typeof record.en !== 'string' || typeof record.zh !== 'string') return undefined
  return { en: record.en, zh: record.zh }
}

function finiteCount(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null
}

function registryPlugin(value: unknown): RegistryPlugin | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const description = text(record.description)
  const stars = finiteCount(record.stars)
  const downloads = finiteCount(record.downloads)
  if (typeof record.name !== 'string' || typeof record.owner !== 'string' || typeof record.url !== 'string'
    || typeof record.category !== 'string' || (record.npm !== null && typeof record.npm !== 'string') || typeof record.added !== 'string'
    || description === undefined) return undefined
  return {
    name: record.name,
    owner: record.owner,
    url: record.url,
    category: record.category,
    description,
    npm: record.npm,
    stars,
    downloads,
    added: record.added,
  }
}

function registryDocument(value: unknown): RegistryDocument {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('plugin marketplace registry must be an object')
  }
  const record = value as Record<string, unknown>
  if (typeof record.updated !== 'string' || !Array.isArray(record.plugins)
    || typeof record.categories !== 'object' || record.categories === null || Array.isArray(record.categories)) {
    throw new Error('plugin marketplace registry is missing required fields')
  }
  const categories: Record<string, PluginMarketplaceText> = {}
  for (const [id, candidate] of Object.entries(record.categories)) {
    const label = text(candidate)
    if (label !== undefined) categories[id] = label
  }
  return { updated: record.updated, categories, plugins: record.plugins }
}

function repositoryOf(url: string): string | undefined {
  const match = /^https:\/\/github\.com\/([^/]+)\/([^/#]+)\/?$/.exec(url)
  if (match === null) return undefined
  return `${match[1]}/${match[2]}`
}

function packageName(value: string): string | undefined {
  return /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/.test(value) ? value : undefined
}

function pluginId(repository: string): PluginMarketplaceId {
  return repository.toLocaleLowerCase() as PluginMarketplaceId
}

function hotScore(plugin: RegistryPlugin, now: number): number {
  const added = Date.parse(plugin.added)
  const ageDays = Number.isFinite(added) ? Math.max(0, (now - added) / 86_400_000) : 365
  const popularity = Math.log1p(plugin.stars ?? 0) * 0.62 + Math.log1p(plugin.downloads ?? 0) * 0.38
  const freshness = 1 + 1.8 * Math.exp(-ageDays / 45)
  return Math.round(popularity * freshness * 1000) / 1000
}

async function githubUpdates(config: MarketplaceConfig, token: string | undefined): Promise<Map<string, string> | undefined> {
  const query = new URLSearchParams({
    q: `topic:${config.githubTopic}`,
    sort: 'updated',
    order: 'desc',
    per_page: '100',
  })
  try {
    const value = await fetchJson(`${config.githubApiUrl}/search/repositories?${query}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'deepseek-harness-plugin-marketplace',
        'X-GitHub-Api-Version': '2022-11-28',
        ...token === undefined ? {} : { Authorization: `Bearer ${token}` },
      },
    }, config)
    if (typeof value !== 'object' || value === null || !Array.isArray((value as { items?: unknown }).items)) return undefined
    const updates = new Map<string, string>()
    for (const item of (value as { items: unknown[] }).items) {
      if (typeof item !== 'object' || item === null) continue
      const candidate = item as Partial<GithubSearchItem>
      if (typeof candidate.full_name === 'string' && typeof candidate.pushed_at === 'string') {
        updates.set(candidate.full_name.toLocaleLowerCase(), candidate.pushed_at)
      }
    }
    return updates
  } catch {
    return undefined
  }
}

/**
 * Load the curated registry and enrich the most recently changed repositories.
 * A GitHub quota failure does not hide the catalog: only update timestamps are omitted.
 */
export async function loadMarketplace(
  config: MarketplaceConfig,
  installedPackages: ReadonlySet<string>,
  githubToken?: string,
): Promise<PluginMarketplaceSnapshot> {
  const [rawRegistry, updates] = await Promise.all([
    fetchJson(config.registryUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'deepseek-harness-plugin-marketplace' },
    }, config, config.registryRequestTimeoutMs),
    githubUpdates(config, githubToken),
  ])
  const registry = registryDocument(rawRegistry)
  const now = Date.now()
  const entries: PluginMarketplaceEntry[] = []
  for (const raw of registry.plugins) {
    const plugin = registryPlugin(raw)
    if (plugin === undefined) continue
    const repository = repositoryOf(plugin.url)
    const npmName = plugin.npm === null ? undefined : packageName(plugin.npm)
    const installName = npmName ?? packageName(plugin.name)
    if (repository === undefined || installName === undefined || registry.categories[plugin.category] === undefined) continue
    entries.push({
      pluginId: pluginId(repository),
      name: plugin.name,
      owner: plugin.owner,
      repository,
      repositoryUrl: plugin.url,
      packageName: installName,
      installation: npmName === undefined ? 'github' : 'npm',
      categoryId: plugin.category,
      description: plugin.description,
      stars: plugin.stars,
      downloads: plugin.downloads,
      addedAt: plugin.added,
      updatedAt: updates?.get(repository.toLocaleLowerCase()) ?? null,
      hotScore: hotScore(plugin, now),
      installed: installedPackages.has(installName),
    })
    if (entries.length >= config.maxEntries) break
  }
  const categories: PluginMarketplaceCategory[] = Object.entries(registry.categories)
    .map(([id, label]) => ({ id, ...label }))
  return {
    categories,
    entries,
    fetchedAt: new Date(now).toISOString(),
    registryUpdatedAt: registry.updated,
    catalogRevision: createHash('sha256').update(JSON.stringify(entries.map(entry => [
      entry.pluginId, entry.repository, entry.packageName, entry.installation,
    ]))).digest('hex'),
    stale: false,
    githubEnrichment: updates === undefined ? 'unavailable' : 'partial',
  }
}

/** Canonical catalog id from a GitHub full_name. */
export function marketplacePluginId(repository: string): PluginMarketplaceId {
  return pluginId(repository)
}

/** Read a versioned, normalized catalog cache written by this Host. */
export async function readMarketplaceCache(filename: string): Promise<PluginMarketplaceSnapshot | undefined> {
  try {
    const document = JSON.parse(await readFile(filename, 'utf8')) as unknown
    if (typeof document !== 'object' || document === null || (document as { version?: unknown }).version !== 1) return undefined
    const snapshot = (document as { snapshot?: unknown }).snapshot
    if (typeof snapshot !== 'object' || snapshot === null) return undefined
    const value = snapshot as Record<string, unknown>
    if (!Array.isArray(value.categories) || !Array.isArray(value.entries)
      || typeof value.fetchedAt !== 'string' || typeof value.registryUpdatedAt !== 'string'
      || typeof value.catalogRevision !== 'string' || !/^[a-f0-9]{64}$/.test(value.catalogRevision)) return undefined
    if (!value.categories.every((item) => {
      if (typeof item !== 'object' || item === null) return false
      const category = item as Record<string, unknown>
      return typeof category.id === 'string' && typeof category.en === 'string' && typeof category.zh === 'string'
    })) return undefined
    if (!value.entries.every((item) => {
      if (typeof item !== 'object' || item === null) return false
      const entry = item as Record<string, unknown>
      const description = entry.description
      return typeof entry.pluginId === 'string' && typeof entry.name === 'string' && typeof entry.owner === 'string'
        && typeof entry.repository === 'string' && typeof entry.repositoryUrl === 'string' && typeof entry.packageName === 'string'
        && (entry.installation === 'npm' || entry.installation === 'github') && typeof entry.categoryId === 'string'
        && typeof description === 'object' && description !== null
        && typeof (description as Record<string, unknown>).en === 'string'
        && typeof (description as Record<string, unknown>).zh === 'string'
        && (entry.stars === null || (typeof entry.stars === 'number' && Number.isFinite(entry.stars)))
        && (entry.downloads === null || (typeof entry.downloads === 'number' && Number.isFinite(entry.downloads)))
        && typeof entry.addedAt === 'string' && (entry.updatedAt === null || typeof entry.updatedAt === 'string')
        && typeof entry.hotScore === 'number' && Number.isFinite(entry.hotScore) && typeof entry.installed === 'boolean'
    })) return undefined
    return {
      categories: value.categories as PluginMarketplaceCategory[],
      entries: value.entries as PluginMarketplaceEntry[],
      fetchedAt: value.fetchedAt,
      registryUpdatedAt: value.registryUpdatedAt,
      catalogRevision: value.catalogRevision,
      stale: true,
      githubEnrichment: 'unavailable',
    }
  } catch {
    return undefined
  }
}

/** Atomically persist a normalized catalog for next-start offline fallback. */
export async function writeMarketplaceCache(filename: string, snapshot: PluginMarketplaceSnapshot): Promise<void> {
  await mkdir(dirname(filename), { recursive: true })
  await writeFileAtomic(filename, `${JSON.stringify({ version: 1, snapshot })}\n`, { mode: 0o600 })
}

/** Resolve one catalog entry to an immutable package-manager target. */
export async function resolveMarketplaceInstallTarget(
  entry: PluginMarketplaceEntry,
  config: MarketplaceConfig,
  githubToken?: string,
): Promise<{ readonly installSpec: string; readonly expectedVersion?: string }> {
  if (entry.installation === 'npm') {
    const encoded = encodeURIComponent(entry.packageName)
    const value = await fetchJson(`https://registry.npmjs.org/${encoded}/latest`, {
      headers: { Accept: 'application/json', 'User-Agent': 'deepseek-harness-plugin-marketplace' },
    }, config)
    const version = typeof value === 'object' && value !== null ? (value as { version?: unknown }).version : undefined
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
      throw new Error('plugin marketplace registry returned an invalid exact version')
    }
    return { installSpec: `${entry.packageName}@${version}`, expectedVersion: version }
  }
  const value = await fetchJson(`${config.githubApiUrl}/repos/${entry.repository}/commits/HEAD`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'deepseek-harness-plugin-marketplace',
      'X-GitHub-Api-Version': '2022-11-28',
      ...githubToken === undefined ? {} : { Authorization: `Bearer ${githubToken}` },
    },
  }, config)
  const sha = typeof value === 'object' && value !== null ? (value as Partial<GithubCommit>).sha : undefined
  if (typeof sha !== 'string' || !/^[a-f0-9]{40}$/.test(sha)) throw new Error('plugin marketplace GitHub commit is invalid')
  return { installSpec: `github:${entry.repository}#${sha}` }
}

/** Read the viewer's starred catalog repositories, bounded by configured pages. */
export async function loadViewerStars(
  config: MarketplaceConfig,
  token: string,
): Promise<ReadonlySet<PluginMarketplaceId>> {
  const result = new Set<PluginMarketplaceId>()
  for (let page = 1; page <= config.maxStarPages; page += 1) {
    const value = await fetchJson(`${config.githubApiUrl}/user/starred?per_page=100&page=${page}`, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'User-Agent': 'deepseek-harness-plugin-marketplace',
        'X-GitHub-Api-Version': '2022-11-28',
      },
    }, config)
    if (!Array.isArray(value)) throw new Error('plugin marketplace GitHub starred response is invalid')
    for (const item of value) {
      const fullName = typeof item === 'object' && item !== null ? (item as { full_name?: unknown }).full_name : undefined
      if (typeof fullName === 'string') result.add(pluginId(fullName))
    }
    if (value.length < 100) break
  }
  return result
}

/** Apply one idempotent GitHub star mutation for a catalog repository. */
export async function setRepositoryStar(
  config: MarketplaceConfig,
  repository: string,
  token: string,
  starred: boolean,
): Promise<void> {
  const response = await fetch(`${config.githubApiUrl}/user/starred/${repository}`, {
    method: starred ? 'PUT' : 'DELETE',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'Content-Length': '0',
      'User-Agent': 'deepseek-harness-plugin-marketplace',
      'X-GitHub-Api-Version': '2022-11-28',
    },
    signal: AbortSignal.timeout(config.requestTimeoutMs),
  })
  if (!response.ok) throw new Error(`plugin marketplace GitHub star failed: ${response.status}`)
}
