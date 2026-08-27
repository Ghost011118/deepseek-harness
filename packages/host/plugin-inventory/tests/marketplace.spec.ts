import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  loadMarketplace,
  loadViewerStars,
  readMarketplaceCache,
  resolveMarketplaceInstallTarget,
  setRepositoryStar,
  writeMarketplaceCache,
  type MarketplaceConfig,
} from '../src/marketplace.ts'

const dirs: string[] = []
const config: MarketplaceConfig = {
  registryUrl: 'https://catalog.test/plugins.json',
  githubApiUrl: 'https://api.github.test',
  githubTopic: 'dsh-plugin',
  registryRequestTimeoutMs: 5_000,
  requestTimeoutMs: 5_000,
  maxCatalogBytes: 100_000,
  maxEntries: 10,
  maxStarPages: 2,
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const json = (value: unknown, status = 200): Response => new Response(JSON.stringify(value), {
  status,
  headers: { 'Content-Type': 'application/json' },
})

describe('plugin marketplace Host boundary', () => {
  it('normalizes the curated allowlist and resolves immutable npm and GitHub targets', async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url === config.registryUrl) return json({
        updated: '2026-08-27',
        categories: { tools: { en: 'Tools', zh: '工具' } },
        plugins: [
          { name: 'npm-plugin', owner: 'owner', url: 'https://github.com/owner/npm-plugin', category: 'tools',
            description: { en: 'npm', zh: 'npm' }, npm: '@scope/npm-plugin', stars: 10, downloads: 20, added: '2026-08-01' },
          { name: 'git-plugin', owner: 'owner', url: 'https://github.com/owner/git-plugin', category: 'tools',
            description: { en: 'git', zh: 'git' }, npm: null, stars: 'unavailable', downloads: null, added: '2026-08-02' },
          { name: '--option', owner: 'owner', url: 'https://github.com/owner/bad', category: 'tools',
            description: { en: 'bad', zh: 'bad' }, npm: null, stars: 0, downloads: 0, added: '2026-08-03' },
        ],
      })
      if (url.includes('/search/repositories')) return json({ items: [
        { full_name: 'owner/npm-plugin', pushed_at: '2026-08-26T00:00:00Z' },
      ] })
      if (url.includes('registry.npmjs.org')) return json({ version: '1.2.3' })
      if (url.endsWith('/repos/owner/git-plugin/commits/HEAD')) return json({ sha: 'a'.repeat(40) })
      throw new Error(`unexpected URL ${url}`)
    })
    vi.stubGlobal('fetch', fetch)

    const snapshot = await loadMarketplace(config, new Set(['@scope/npm-plugin']))
    expect(snapshot.githubEnrichment).toBe('partial')
    expect(snapshot.entries).toHaveLength(2)
    expect(snapshot.entries[0]).toMatchObject({
      pluginId: 'owner/npm-plugin', installation: 'npm', installed: true,
      updatedAt: '2026-08-26T00:00:00Z',
    })
    expect(snapshot.entries[1]).toMatchObject({
      pluginId: 'owner/git-plugin', installation: 'github', stars: null, downloads: null,
    })
    expect(await resolveMarketplaceInstallTarget(snapshot.entries[0]!, config)).toEqual({
      installSpec: '@scope/npm-plugin@1.2.3', expectedVersion: '1.2.3',
    })
    expect(await resolveMarketplaceInstallTarget(snapshot.entries[1]!, config)).toEqual({
      installSpec: `github:owner/git-plugin#${'a'.repeat(40)}`,
    })
  })

  it('persists an offline stale fallback and bounds GitHub star synchronization', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-marketplace-'))
    dirs.push(dir)
    const filename = join(dir, 'cache', 'catalog.json')
    const snapshot = {
      categories: [{ id: 'tools', en: 'Tools', zh: '工具' }],
      entries: [{
        pluginId: 'owner/plugin' as never,
        name: 'plugin', owner: 'owner', repository: 'owner/plugin', repositoryUrl: 'https://github.com/owner/plugin',
        packageName: 'plugin', installation: 'npm' as const, categoryId: 'tools', description: { en: 'x', zh: 'x' },
        stars: 1, downloads: 2, addedAt: '2026-08-01', updatedAt: null, hotScore: 1, installed: false,
      }],
      fetchedAt: '2026-08-27T00:00:00Z', registryUpdatedAt: '2026-08-27', stale: false,
      catalogRevision: 'a'.repeat(64),
      githubEnrichment: 'partial' as const,
    }
    await writeMarketplaceCache(filename, snapshot)
    await expect(readMarketplaceCache(filename)).resolves.toMatchObject({ stale: true, githubEnrichment: 'unavailable' })

    const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : input.toString()
      if (url.includes('/user/starred?')) return json([{ full_name: 'owner/plugin' }])
      if (url.endsWith('/user/starred/owner/plugin')) return new Response(null, { status: 204 })
      throw new Error(`unexpected URL ${url} ${init?.method ?? 'GET'}`)
    })
    vi.stubGlobal('fetch', fetch)
    await expect(loadViewerStars(config, 'token')).resolves.toEqual(new Set(['owner/plugin']))
    await expect(setRepositoryStar(config, 'owner/plugin', 'token', true)).resolves.toBeUndefined()
    expect(fetch).toHaveBeenLastCalledWith(expect.stringContaining('/user/starred/owner/plugin'), expect.objectContaining({ method: 'PUT' }))
  })
})
