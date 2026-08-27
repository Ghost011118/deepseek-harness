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

/** Serializable Profile-owned plugin-admission policy. */
export interface PluginGovernorPolicyView {
  readonly allow?: readonly string[]
  /** Plugins in the White List remain enabled even if ordinary policy would disable them. */
  readonly whitelist?: readonly string[]
  readonly deny?: readonly string[]
  /** User-maintained conflict priority by entry id. P0 wins over P3. */
  readonly priorities?: Readonly<Record<string, 0 | 1 | 2 | 3>>
  readonly exclusive?: readonly (readonly string[])[]
}

/** Full editable policy request; null clears the Profile policy. */
export interface PluginGovernorSaveRequest {
  readonly governor: PluginGovernorPolicyView | null
}

/** Current policy plus the known Loader entry ids it may safely reference. */
export interface PluginGovernorSnapshot {
  readonly governor: PluginGovernorPolicyView | null
  readonly entries: readonly PluginInventoryEntry[]
  /** The active Loader tree is unchanged; a supervised restart applies this policy. */
  readonly restartRequired: true
}

/** One completed, supervisor-recorded policy trial safe to show in Settings. */
export interface PluginGovernorTrial {
  readonly id: string
  readonly requestedAt: string
  readonly completedAt: string
  readonly result: 'applied' | 'rolled-back'
  readonly reason: string
}

/** A staged restoration request, applied by the supervised restart path. */
export interface PluginGovernorRestoreReceipt {
  readonly transactionId: string
  readonly restartRequired: true
}

/** One non-group Loader entry exposed to trusted clients. */
export interface PluginInventoryEntry {
  readonly entryId: PluginEntryId
  /** Exact module specifier imported by the Loader entry. */
  readonly moduleName: string
  /** Effective governor priority: user setting when present, otherwise a safe default. */
  readonly priority: 0 | 1 | 2 | 3
  /** Effective Loader enablement, including disabled ancestor groups. */
  readonly enabled: boolean
  readonly fiberPhase: PluginFiberPhase
}

/** Point-in-time inventory returned by the plugin inventory Remote. */
export interface PluginInventorySnapshot {
  readonly entries: readonly PluginInventoryEntry[]
}
