import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable Loader-tree identity of one configured plugin entry. */
export type PluginEntryId = Branded<'PluginEntryId'>

/** Lifecycle state of an entry's root Fiber, or null when it has no live root Fiber. */
export type PluginFiberPhase =
  | 'pending'
  | 'loading'
  | 'active'
  | 'failed'
  | 'unloading'
  | null

/** One non-group Loader entry exposed to trusted clients. */
export interface PluginInventoryEntry {
  readonly entryId: PluginEntryId
  /** Exact module specifier imported by the Loader entry. */
  readonly moduleName: string
  /** Effective Loader enablement, including disabled ancestor groups. */
  readonly enabled: boolean
  readonly fiberPhase: PluginFiberPhase
}

/** Point-in-time inventory returned by the plugin inventory Remote. */
export interface PluginInventorySnapshot {
  readonly entries: readonly PluginInventoryEntry[]
}

/** Stable curated-market identity, equal to the lower-cased GitHub owner/repository pair. */
export type PluginMarketplaceId = Branded<'PluginMarketplaceId'>

/** Bilingual catalog text supplied by the curated registry. */
export interface PluginMarketplaceText {
  readonly en: string
  readonly zh: string
}

/** One functional category from the curated registry. */
export interface PluginMarketplaceCategory extends PluginMarketplaceText {
  readonly id: string
}

/** One installable, GitHub-backed catalog entry. */
export interface PluginMarketplaceEntry {
  readonly pluginId: PluginMarketplaceId
  readonly name: string
  readonly owner: string
  /** Canonical GitHub owner/repository pair. */
  readonly repository: string
  readonly repositoryUrl: string
  /** Registry package installed into the active Profile. */
  readonly packageName: string
  /** Immutable target selection strategy owned by the Host. */
  readonly installation: 'npm' | 'github'
  readonly categoryId: string
  readonly description: PluginMarketplaceText
  /** Catalog metric when published; null means the upstream source did not provide it. */
  readonly stars: number | null
  /** Catalog metric when published; GitHub-only entries commonly have no download count. */
  readonly downloads: number | null
  readonly addedAt: string
  /** GitHub repository update time when the refresh quota allowed enrichment. */
  readonly updatedAt: string | null
  /** Host-owned deterministic recent-popularity score; larger sorts first. */
  readonly hotScore: number
  readonly installed: boolean
}

/** Live catalog projection refreshed once by the Host at DSH startup. */
export interface PluginMarketplaceSnapshot {
  readonly categories: readonly PluginMarketplaceCategory[]
  readonly entries: readonly PluginMarketplaceEntry[]
  readonly fetchedAt: string
  readonly registryUpdatedAt: string
  /** SHA-256 of the normalized install allowlist used to reject stale install gestures. */
  readonly catalogRevision: string
  readonly stale: boolean
  readonly githubEnrichment: 'partial' | 'unavailable'
}

/** Catalog read request; refresh is true only for an explicit user retry. */
export interface PluginMarketplaceRequest {
  readonly refresh: boolean
}

/** Install request references only a catalog identity, never an arbitrary package spec. */
export interface PluginMarketplaceInstallRequest {
  readonly pluginId: PluginMarketplaceId
  /** Registry revision rendered by the acting client; stale cards cannot retarget an install. */
  readonly catalogRevision: string
}

/** Committed Profile dependency write returned to the browser. */
export interface PluginMarketplaceInstallReceipt {
  readonly pluginId: PluginMarketplaceId
  readonly packageName: string
  readonly version: string
  readonly restartRequired: true
}

/** Viewer-star synchronization result, limited to repositories in this catalog. */
export interface PluginMarketplaceViewerStars {
  readonly pluginIds: readonly PluginMarketplaceId[]
}

/** Idempotent GitHub star mutation for one curated repository. */
export interface PluginMarketplaceStarRequest {
  readonly pluginId: PluginMarketplaceId
  readonly starred: boolean
}

/** Star state after GitHub accepted the mutation. */
export interface PluginMarketplaceStarReceipt {
  readonly pluginId: PluginMarketplaceId
  readonly starred: boolean
}
