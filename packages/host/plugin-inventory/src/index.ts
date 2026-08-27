/** Read-only projection of the current Cordis Loader plugin entries. */

import { join } from 'node:path'

import type { Context, FiberState } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
// Typert-generated ./typert and ./remote artifacts import Zod at runtime.
import type {} from 'zod'
import type {
  PluginEntryId,
  PluginFiberPhase,
  PluginInventoryEntry,
  PluginInventorySnapshot,
  PluginMarketplaceEntry,
  PluginMarketplaceInstallReceipt,
  PluginMarketplaceInstallRequest,
  PluginMarketplaceRequest,
  PluginMarketplaceSnapshot,
  PluginMarketplaceStarReceipt,
  PluginMarketplaceStarRequest,
  PluginMarketplaceViewerStars,
} from './types.ts'
import {
  loadMarketplace,
  loadViewerStars,
  readMarketplaceCache,
  resolveMarketplaceInstallTarget,
  setRepositoryStar,
  writeMarketplaceCache,
  type MarketplaceConfig,
} from './marketplace.ts'

export type * from './types.ts'

interface ProfilePluginControl {
  installed(): readonly string[]
  install(
    request: { packageName: string; installSpec: string; expectedVersion?: string },
    signal?: AbortSignal,
  ): Promise<{ packageName: string; version: string; restartRequired: true }>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    profilePluginControl: ProfilePluginControl
  }
}

const GITHUB_TOKEN_REF = credentialRef('GITHUB_TOKEN')

const MARKETPLACE_CONFIG: MarketplaceConfig = {
  registryUrl: 'https://awesome-dsh-plugin.com/plugins.json',
  githubApiUrl: 'https://api.github.com',
  githubTopic: 'dsh-plugin',
  registryRequestTimeoutMs: 30_000,
  requestTimeoutMs: 15_000,
  maxCatalogBytes: 12 * 1024 * 1024,
  maxEntries: 2_500,
  maxStarPages: 10,
}
/** Brand an existing Loader-tree entry id at the owning boundary. */
function pluginEntryId(value: string): PluginEntryId {
  return value as PluginEntryId
}

/** Runtime mirror: FiberState is a cross-package const enum. */
const FIBER_STATE = {
  PENDING: 0 as FiberState.PENDING,
  LOADING: 1 as FiberState.LOADING,
  ACTIVE: 2 as FiberState.ACTIVE,
  FAILED: 3 as FiberState.FAILED,
  DISPOSED: 4 as FiberState.DISPOSED,
  UNLOADING: 5 as FiberState.UNLOADING,
} as const

/** Complete public projection of Cordis Fiber states. */
const FIBER_PHASE = {
  [FIBER_STATE.PENDING]: 'pending',
  [FIBER_STATE.LOADING]: 'loading',
  [FIBER_STATE.ACTIVE]: 'active',
  [FIBER_STATE.FAILED]: 'failed',
  [FIBER_STATE.DISPOSED]: null,
  [FIBER_STATE.UNLOADING]: 'unloading',
} as const satisfies Record<FiberState, PluginFiberPhase>

/** Remote-only service exposing the Loader's current non-group entry state. */
export class PluginInventoryGateway extends TypertRemoteService {
  // Listing and public discovery remain available in minimal Hosts. Profile
  // mutation and GitHub credentials are checked only by the actions that need them.
  static inject = ['loader']

  private marketplaceSnapshot: PluginMarketplaceSnapshot | undefined
  private marketplaceRefresh: Promise<PluginMarketplaceSnapshot> | undefined
  private readonly marketplaceCachePath = join(resolveDshHome(), 'cache', 'plugin-marketplace-v1.json')

  constructor(ctx: Context) {
    super(ctx, 'pluginInventory')
    // Host construction is the DSH login boundary. Refresh directly here so
    // slow public network work never occupies a browser Remote request.
    void this.startMarketplaceRefresh().catch((error: unknown) => {
      this.ctx.logger.warn('plugin marketplace background refresh failed')
      this.ctx.logger.warn(error)
    })
  }

  /**
   * Read the Loader directly on every call. Cordis's internal plugin/status
   * events already maintain Entry.fiber and Fiber.state, so a second cache
   * would only add another lifecycle truth to keep synchronized.
   * @returns Current non-group Loader entries in Loader order.
   */
  @Remote('list')
  list(): PluginInventorySnapshot {
    const entries: PluginInventoryEntry[] = []
    for (const entry of this.ctx.loader.entries()) {
      if (entry.options.group) continue
      entries.push({
        entryId: pluginEntryId(entry.id),
        moduleName: entry.options.name,
        enabled: !entry.disabled,
        fiberPhase: entry.fiber === undefined ? null : FIBER_PHASE[entry.fiber.state],
      })
    }
    return { entries }
  }

  /** Start one network refresh without occupying a Remote request until it settles. */
  private startMarketplaceRefresh(): Promise<PluginMarketplaceSnapshot> {
    if (this.marketplaceRefresh !== undefined) return this.marketplaceRefresh
    const refresh = (async () => {
      try {
        // Public discovery deliberately does not resolve GitHub credentials. A
        // credential is touched only after an explicit viewer star action.
        const profilePlugins = this.ctx.get('profilePluginControl')
        const snapshot = await loadMarketplace(MARKETPLACE_CONFIG, new Set(profilePlugins?.installed() ?? []))
        this.marketplaceSnapshot = snapshot
        try {
          await writeMarketplaceCache(this.marketplaceCachePath, snapshot)
        } catch (error) {
          this.ctx.logger.warn('plugin marketplace cache write failed')
          this.ctx.logger.warn(error)
        }
        return snapshot
      } catch (error) {
        this.marketplaceSnapshot ??= await readMarketplaceCache(this.marketplaceCachePath)
        if (this.marketplaceSnapshot !== undefined) {
          return { ...this.snapshotWithInstalledState(this.marketplaceSnapshot), stale: true, githubEnrichment: 'unavailable' as const }
        }
        throw error
      }
    })()
    this.marketplaceRefresh = refresh
    void refresh.finally(() => {
      if (this.marketplaceRefresh === refresh) this.marketplaceRefresh = undefined
    }).catch(() => undefined)
    return refresh
  }

  /** Read the current catalog, waiting only when no prior snapshot is available. */
  @Remote('marketplace')
  async marketplace(request: PluginMarketplaceRequest): Promise<PluginMarketplaceSnapshot> {
    if (!request.refresh && this.marketplaceSnapshot !== undefined) {
      return this.snapshotWithInstalledState(this.marketplaceSnapshot)
    }
    return this.startMarketplaceRefresh()
  }

  /** Install only the immutable target resolved from the current curated catalog. */
  @Remote('installMarketplacePlugin')
  async installMarketplacePlugin(
    request: PluginMarketplaceInstallRequest,
    signal: AbortSignal,
  ): Promise<PluginMarketplaceInstallReceipt> {
    const snapshot = await this.marketplace({ refresh: false })
    if (request.catalogRevision !== snapshot.catalogRevision) {
      throw new Error('plugin marketplace catalog changed; refresh before installing')
    }
    const entry = this.catalogEntry(snapshot, request.pluginId)
    if (entry.installed) throw new Error('plugin marketplace entry is already installed')
    try {
      const profilePlugins = this.ctx.get('profilePluginControl')
      if (profilePlugins === undefined) throw new Error('Profile plugin installation is unavailable in this Host.')
      const target = await resolveMarketplaceInstallTarget(entry, MARKETPLACE_CONFIG)
      const deadline = AbortSignal.timeout(180_000)
      const receipt = await profilePlugins.install(
        { packageName: entry.packageName, ...target },
        AbortSignal.any([signal, deadline]),
      )
      this.marketplaceSnapshot = {
        ...snapshot,
        entries: snapshot.entries.map(item => item.pluginId === entry.pluginId ? { ...item, installed: true } : item),
      }
      return { pluginId: entry.pluginId, ...receipt }
    } catch (error) {
      this.ctx.logger.warn('plugin marketplace install failed for %s', entry.repository)
      this.ctx.logger.warn(error)
      throw new Error('Plugin installation failed. Check the Host log for details and try again.')
    }
  }

  /** Read starred state only after the user has chosen to connect GitHub. */
  @Remote('viewerStars')
  async viewerStars(): Promise<PluginMarketplaceViewerStars> {
    const token = await this.githubToken()
    const snapshot = await this.marketplace({ refresh: false })
    const allowed = new Set(snapshot.entries.map(entry => entry.pluginId as string))
    const starred = await loadViewerStars(MARKETPLACE_CONFIG, token)
    return { pluginIds: [...starred].filter(id => allowed.has(id as string)) }
  }

  /** Star or unstar one curated repository; a browser cannot name an arbitrary repo. */
  @Remote('setMarketplaceStar')
  async setMarketplaceStar(request: PluginMarketplaceStarRequest): Promise<PluginMarketplaceStarReceipt> {
    const token = await this.githubToken()
    const snapshot = await this.marketplace({ refresh: false })
    const entry = this.catalogEntry(snapshot, request.pluginId)
    await setRepositoryStar(MARKETPLACE_CONFIG, entry.repository, token, request.starred)
    return { pluginId: entry.pluginId, starred: request.starred }
  }

  private catalogEntry(snapshot: PluginMarketplaceSnapshot, pluginId: string): PluginMarketplaceEntry {
    const entry = snapshot.entries.find(candidate => candidate.pluginId === pluginId)
    if (entry === undefined) throw new Error('plugin marketplace entry is not in the current catalog')
    return entry
  }

  private snapshotWithInstalledState(snapshot: PluginMarketplaceSnapshot): PluginMarketplaceSnapshot {
    const installed = new Set(this.ctx.get('profilePluginControl')?.installed() ?? [])
    return { ...snapshot, entries: snapshot.entries.map(entry => ({ ...entry, installed: installed.has(entry.packageName) })) }
  }

  private async githubToken(): Promise<string> {
    const credentials = this.ctx.get('credentials')
    if (credentials === undefined) throw new Error('GitHub connection is unavailable in this Host.')
    const token = (await credentials.resolve(GITHUB_TOKEN_REF))?.value
    if (token === undefined) throw new Error('Connect GitHub before starring a plugin.')
    return token
  }
}

export default PluginInventoryGateway
