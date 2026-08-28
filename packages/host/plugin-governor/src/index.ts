/** Profile plugin-governor Remote, independent from inventory and marketplace. */

import type { Context, FiberState } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { TypertRemoteService, Remote } from '@deepseek-ai/dsh-typert-protocol'
import type {} from 'zod'
import type {
  GovernedPluginEntry,
  GovernedPluginEntryId,
  GovernedPluginFiberPhase,
  PluginGovernorPolicyView,
  PluginGovernorRestoreReceipt,
  PluginGovernorSaveRequest,
  PluginGovernorSnapshot,
  PluginGovernorTrial,
} from './types.ts'

export type * from './types.ts'

interface ProfileGovernorControl {
  read(): PluginGovernorPolicy | undefined
  write(policy: PluginGovernorPolicy | undefined): void
  stage(policy: PluginGovernorPolicy | undefined): string
  history(): readonly unknown[]
  restorePrevious(): string
}

interface PluginGovernorPolicy {
  allow?: string[]
  whitelist?: string[]
  deny?: string[]
  priorities?: Record<string, 0 | 1 | 2 | 3>
  exclusive?: string[][]
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    profileGovernorControl: ProfileGovernorControl
  }
}

function governedEntryId(value: string): GovernedPluginEntryId {
  return value as GovernedPluginEntryId
}

function classifyPlugin(name: string): { readonly priority: 0 | 1 | 2 | 3 } {
  const normalized = name.toLowerCase()
  if (normalized.includes('plugin-inventory') || normalized.includes('plugin-governor')) return { priority: 0 }
  if (normalized.includes('loader') || normalized.includes('dsh-base') || normalized.includes('web-app')) return { priority: 1 }
  if (normalized.includes('experimental') || normalized.includes('example')) return { priority: 3 }
  return { priority: 2 }
}

const FIBER_STATE = {
  PENDING: 0 as FiberState.PENDING,
  LOADING: 1 as FiberState.LOADING,
  ACTIVE: 2 as FiberState.ACTIVE,
  FAILED: 3 as FiberState.FAILED,
  DISPOSED: 4 as FiberState.DISPOSED,
  UNLOADING: 5 as FiberState.UNLOADING,
} as const

const FIBER_PHASE = {
  [FIBER_STATE.PENDING]: 'pending',
  [FIBER_STATE.LOADING]: 'loading',
  [FIBER_STATE.ACTIVE]: 'active',
  [FIBER_STATE.FAILED]: 'failed',
  [FIBER_STATE.DISPOSED]: null,
  [FIBER_STATE.UNLOADING]: 'unloading',
} as const satisfies Record<FiberState, GovernedPluginFiberPhase>

/** Remote-only service for Profile admission policy. */
export class PluginGovernorGateway extends TypertRemoteService {
  static inject = ['loader', 'profileGovernorControl']

  constructor(ctx: Context) {
    super(ctx, 'pluginGovernor')
  }

  private entries(): GovernedPluginEntry[] {
    const entries: GovernedPluginEntry[] = []
    const policy = this.ctx.profileGovernorControl.read()
    for (const entry of this.ctx.loader.entries()) {
      if (entry.options.group) continue
      entries.push({
        entryId: governedEntryId(entry.id),
        moduleName: entry.options.name,
        priority: policy?.priorities?.[entry.id] ?? classifyPlugin(entry.options.name).priority,
        enabled: !entry.disabled,
        fiberPhase: entry.fiber === undefined ? null : FIBER_PHASE[entry.fiber.state],
      })
    }
    return entries
  }

  /** Return the Profile policy and current ids it may reference. */
  @Remote('snapshot')
  snapshot(): PluginGovernorSnapshot {
    return {
      governor: snapshotGovernor(this.ctx.profileGovernorControl.read()),
      entries: this.entries(),
      restartRequired: true,
    }
  }

  /** Validate and stage a whole Profile policy without changing the live tree. */
  @Remote('save')
  save(request: PluginGovernorSaveRequest): PluginGovernorSnapshot {
    const entries = this.entries()
    const governor = request.governor === null
      ? undefined
      : validateGovernor(request.governor, new Set(entries.map(entry => entry.entryId as string)))
    if (governor !== undefined) validateExclusiveEligibility(governor, entries)
    this.ctx.profileGovernorControl.stage(governor)
    return { governor: snapshotGovernor(governor), entries, restartRequired: true }
  }

  /** Recent supervised trial outcomes, newest last. */
  @Remote('history')
  history(): readonly PluginGovernorTrial[] {
    return this.ctx.profileGovernorControl.history().flatMap((item): PluginGovernorTrial[] => {
      if (typeof item !== 'object' || item === null) return []
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string' || typeof record.requestedAt !== 'string'
        || typeof record.completedAt !== 'string'
        || (record.result !== 'applied' && record.result !== 'rolled-back')
        || typeof record.reason !== 'string') return []
      return [{
        id: record.id,
        requestedAt: record.requestedAt,
        completedAt: record.completedAt,
        result: record.result,
        reason: record.reason,
      }]
    })
  }

  /** Queue restoration of the last successfully applied policy. */
  @Remote('restore')
  restore(): PluginGovernorRestoreReceipt {
    return { transactionId: this.ctx.profileGovernorControl.restorePrevious(), restartRequired: true }
  }
}

function validateExclusiveEligibility(
  policy: PluginGovernorPolicy,
  entries: readonly GovernedPluginEntry[],
): void {
  const allowed = policy.allow === undefined ? undefined : new Set(policy.allow)
  const whitelist = new Set(policy.whitelist)
  const denied = new Set(policy.deny)
  const enabled = new Set(entries.filter(entry => entry.enabled).map(entry => entry.entryId as string))
  for (const group of policy.exclusive ?? []) {
    const available = group.filter(id => whitelist.has(id)
      || (enabled.has(id) && !denied.has(id) && (allowed === undefined || allowed.has(id))))
    if (available.length > 1) {
      throw new Error(`plugin governor exclusive group has multiple enabled entries: ${available.map(id => JSON.stringify(id)).join(', ')}`)
    }
  }
}

function snapshotGovernor(governor: PluginGovernorPolicy | undefined): PluginGovernorPolicyView | null {
  if (governor === undefined) return null
  return {
    ...governor.allow === undefined ? {} : { allow: [...governor.allow] },
    ...governor.whitelist === undefined ? {} : { whitelist: [...governor.whitelist] },
    ...governor.deny === undefined ? {} : { deny: [...governor.deny] },
    ...governor.priorities === undefined ? {} : { priorities: { ...governor.priorities } },
    ...governor.exclusive === undefined ? {} : { exclusive: governor.exclusive.map(group => [...group]) },
  }
}

function validateGovernor(input: PluginGovernorPolicyView, known: ReadonlySet<string>): PluginGovernorPolicy {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('plugin governor must be an object')
  }
  const values = (value: unknown, field: string): string[] | undefined => {
    if (value === undefined) return undefined
    if (!Array.isArray(value)) throw new Error(`plugin governor ${field} must be an array`)
    const result = new Set<string>()
    for (const id of value) {
      if (typeof id !== 'string' || id === '') throw new Error(`plugin governor ${field} entries must be non-empty strings`)
      if (!known.has(id)) throw new Error(`plugin governor ${field} references unknown entry ${JSON.stringify(id)}`)
      result.add(id)
    }
    return [...result]
  }
  const allow = values(input.allow, 'allow')
  const whitelist = values(input.whitelist, 'whitelist')
  const deny = values(input.deny, 'deny')
  let priorities: Record<string, 0 | 1 | 2 | 3> | undefined
  if (input.priorities !== undefined) {
    if (typeof input.priorities !== 'object' || Array.isArray(input.priorities)) {
      throw new Error('plugin governor priorities must be an object')
    }
    priorities = {}
    for (const [id, priority] of Object.entries(input.priorities)) {
      if (!known.has(id)) throw new Error(`plugin governor priorities references unknown entry ${JSON.stringify(id)}`)
      if (!Number.isInteger(priority) || priority < 0 || priority > 3) {
        throw new Error(`plugin governor priority for ${JSON.stringify(id)} must be P0 through P3`)
      }
      priorities[id] = priority as 0 | 1 | 2 | 3
    }
  }
  if (whitelist !== undefined && deny !== undefined) {
    const denied = new Set(deny)
    const conflict = whitelist.find(id => denied.has(id))
    if (conflict !== undefined) throw new Error(`plugin governor white-listed entry is also denied: ${JSON.stringify(conflict)}`)
  }
  let exclusive: string[][] | undefined
  if (input.exclusive !== undefined) {
    if (!Array.isArray(input.exclusive)) throw new Error('plugin governor exclusive must be an array')
    exclusive = input.exclusive.map((group) => {
      const members = values(group, 'exclusive') ?? []
      if (members.length < 2) throw new Error('plugin governor exclusive groups must contain at least two entries')
      return members
    })
  }
  return {
    ...allow === undefined ? {} : { allow },
    ...whitelist === undefined ? {} : { whitelist },
    ...deny === undefined ? {} : { deny },
    ...priorities === undefined ? {} : { priorities },
    ...exclusive === undefined ? {} : { exclusive },
  }
}

export default PluginGovernorGateway
