import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context, type Plugin } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import PluginGovernorGateway from '../src/index.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

const activePlugin: Plugin.Function = () => {}
const pendingPlugin: Plugin.Object = { inject: ['neverReady'], apply() {} }

async function harness() {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Loader)
  const staged: unknown[] = []
  const history = [{
    id: 'trial-1', requestedAt: '2026-08-27T00:00:00.000Z', completedAt: '2026-08-27T00:00:30.000Z',
    result: 'applied', reason: 'http-200',
  }]
  const restorePrevious = vi.fn(() => 'restore-1')
  ctx.provide('profileGovernorControl', {
    read: () => undefined,
    write: () => {},
    stage: (policy: unknown) => { staged.push(policy); return 'trial-1' },
    history: () => history,
    restorePrevious,
  })
  ctx.loader.builtins.active = activePlugin
  ctx.loader.builtins.pending = pendingPlugin
  await ctx.plugin(PluginGovernorGateway)
  return {
    ctx,
    governor: ctx.get('pluginGovernor') as PluginGovernorGateway,
    staged,
    restorePrevious,
  }
}

describe('PluginGovernorGateway', () => {
  it('publishes only governance methods under an independent namespace', async () => {
    const { governor } = await harness()
    expect(governor.typertRemote).toMatchObject({ serviceKey: 'pluginGovernor', namespace: 'pluginGovernor' })
    expect(remoteMethods(governor).map(item => item.method).sort()).toEqual(['history', 'restore', 'save', 'snapshot'])
  })

  it('stages validated policy without changing the live Loader tree', async () => {
    const { ctx, governor, staged } = await harness()
    const activeId = await ctx.loader.create({ name: 'cordis:active' })
    const pendingId = await ctx.loader.create({ name: 'cordis:pending' })

    expect(governor.snapshot()).toMatchObject({ governor: null, restartRequired: true })
    expect(governor.save({ governor: {
      deny: [activeId], priorities: { [activeId]: 1 }, exclusive: [[activeId, pendingId]],
    } })).toMatchObject({
      governor: { deny: [activeId], priorities: { [activeId]: 1 }, exclusive: [[activeId, pendingId]] },
      restartRequired: true,
    })
    expect(staged).toEqual([{ deny: [activeId], priorities: { [activeId]: 1 }, exclusive: [[activeId, pendingId]] }])
    expect(governor.snapshot().entries.find(entry => entry.entryId === activeId)?.enabled).toBe(true)

    expect(() => governor.save({ governor: { deny: ['missing'] } })).toThrow('unknown entry')
    expect(() => governor.save({ governor: { exclusive: [[activeId]] } })).toThrow('at least two entries')
    expect(() => governor.save({ governor: { exclusive: [[activeId, pendingId]] } })).toThrow('multiple enabled entries')
    expect(() => governor.save({ governor: { whitelist: [activeId], deny: [activeId] } })).toThrow('also denied')
  })

  it('projects supervised history and restores through the governor control only', async () => {
    const { governor, restorePrevious } = await harness()
    expect(governor.history()).toEqual([expect.objectContaining({ id: 'trial-1', result: 'applied', reason: 'http-200' })])
    expect(governor.restore()).toEqual({ transactionId: 'restore-1', restartRequired: true })
    expect(restorePrevious).toHaveBeenCalledOnce()
  })
})
