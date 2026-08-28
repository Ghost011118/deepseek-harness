import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable Loader-tree identity owned by the governor contract. */
export type GovernedPluginEntryId = Branded<'GovernedPluginEntryId'>

/** Lifecycle state of a governed entry's root Fiber. */
export type GovernedPluginFiberPhase =
  | 'pending'
  | 'loading'
  | 'active'
  | 'failed'
  | 'unloading'
  | null

/** Serializable Profile-owned plugin-admission policy. */
export interface PluginGovernorPolicyView {
  readonly allow?: readonly string[]
  readonly whitelist?: readonly string[]
  readonly deny?: readonly string[]
  readonly priorities?: Readonly<Record<string, 0 | 1 | 2 | 3>>
  readonly exclusive?: readonly (readonly string[])[]
}

/** Full editable policy request; null clears the Profile policy. */
export interface PluginGovernorSaveRequest {
  readonly governor: PluginGovernorPolicyView | null
}

/** One non-group Loader entry exposed to the governor UI. */
export interface GovernedPluginEntry {
  readonly entryId: GovernedPluginEntryId
  readonly moduleName: string
  readonly priority: 0 | 1 | 2 | 3
  readonly enabled: boolean
  readonly fiberPhase: GovernedPluginFiberPhase
}

/** Current policy plus the Loader entries it may safely reference. */
export interface PluginGovernorSnapshot {
  readonly governor: PluginGovernorPolicyView | null
  readonly entries: readonly GovernedPluginEntry[]
  readonly restartRequired: true
}

/** One completed, supervisor-recorded policy trial. */
export interface PluginGovernorTrial {
  readonly id: string
  readonly requestedAt: string
  readonly completedAt: string
  readonly result: 'applied' | 'rolled-back'
  readonly reason: string
}

/** A staged restoration request. */
export interface PluginGovernorRestoreReceipt {
  readonly transactionId: string
  readonly restartRequired: true
}
