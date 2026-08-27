import { afterEach, describe, expect, it } from 'vitest'
import { Context, type Plugin } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import PluginInventoryGateway from '../src/index.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

const activePlugin: Plugin.Function = () => {}
const pendingPlugin: Plugin.Object = {
  inject: ['neverReady'],
  apply() {},
}

async function harness(): Promise<{
  ctx: Context
  inventory: PluginInventoryGateway
  writes: Array<unknown>
}> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Loader)
  const writes: Array<unknown> = []
  ctx.provide('profileGovernorControl', { read: () => undefined, write: (policy: unknown) => { writes.push(policy) }, stage: (policy: unknown) => { writes.push(policy); return 'test-transaction' }, history: () => [] })
  ctx.loader.builtins.active = activePlugin
  ctx.loader.builtins.pending = pendingPlugin
  await ctx.plugin(PluginInventoryGateway)
  const inventory = ctx.get('pluginInventory') as PluginInventoryGateway
  return { ctx, inventory, writes }
}

describe('PluginInventoryGateway', () => {
  it('publishes inventory and Profile-governor methods under the pluginInventory namespace', async () => {
    const { inventory } = await harness()
    expect(inventory.typertRemote).toMatchObject({
      serviceKey: 'pluginInventory',
      namespace: 'pluginInventory',
    })
    expect(remoteMethods(inventory)).toEqual(expect.arrayContaining([
      { method: 'list', invocation: { kind: 'direct' } },
      { method: 'governor', invocation: { kind: 'direct' } },
      { method: 'saveGovernor', invocation: { kind: 'direct' } },
    ]))
  })

  it('projects current non-group Loader entries without a second cache', async () => {
    const { ctx, inventory } = await harness()
    const activeId = await ctx.loader.create({ name: 'cordis:active' })
    const pendingId = await ctx.loader.create({ name: 'cordis:pending' })
    const disabledId = await ctx.loader.create({
      name: 'cordis:not-installed',
      disabled: true,
    })
    await ctx.loader.create({ name: 'cordis:active', group: true })

    const snapshot = inventory.list()
    expect(snapshot.entries).toHaveLength(3)
    expect(snapshot.entries).toEqual(expect.arrayContaining([
      {
        entryId: activeId,
        moduleName: 'cordis:active',
        priority: 2,
        enabled: true,
        fiberPhase: 'active',
      },
      {
        entryId: pendingId,
        moduleName: 'cordis:pending',
        priority: 2,
        enabled: true,
        fiberPhase: 'pending',
      },
      {
        entryId: disabledId,
        moduleName: 'cordis:not-installed',
        priority: 2,
        enabled: false,
        fiberPhase: null,
      },
    ]))

    await ctx.loader.update(activeId, { disabled: true })
    expect(inventory.list().entries.find(entry => entry.entryId === activeId)).toEqual({
      entryId: activeId,
      moduleName: 'cordis:active',
      priority: 2,
      enabled: false,
      fiberPhase: null,
    })

    await ctx.loader.remove(pendingId)
    expect(inventory.list().entries.some(entry => entry.entryId === pendingId)).toBe(false)
  })

  it('validates and persists Profile admission rules without changing the live Loader tree', async () => {
    const { ctx, inventory, writes } = await harness()
    const activeId = await ctx.loader.create({ name: 'cordis:active' })
    const pendingId = await ctx.loader.create({ name: 'cordis:pending' })

    expect(inventory.governor()).toMatchObject({ governor: null, restartRequired: true })
    expect(inventory.saveGovernor({ governor: {
      deny: [activeId],
      exclusive: [[activeId, pendingId]],
    } })).toMatchObject({
      governor: { deny: [activeId], exclusive: [[activeId, pendingId]] },
      restartRequired: true,
    })
    expect(writes).toEqual([{ deny: [activeId], exclusive: [[activeId, pendingId]] }])
    expect(inventory.list().entries.find(entry => entry.entryId === activeId)?.enabled).toBe(true)

    expect(() => inventory.saveGovernor({ governor: { deny: ['missing'] } })).toThrow('unknown entry')
    expect(() => inventory.saveGovernor({ governor: { exclusive: [[activeId]] } })).toThrow('at least two entries')
    expect(() => inventory.saveGovernor({ governor: { exclusive: [[activeId, pendingId]] } })).toThrow('multiple enabled entries')
    expect(() => inventory.saveGovernor({ governor: { whitelist: [activeId], deny: [activeId] } })).toThrow('white-listed entry is also denied')
    inventory.saveGovernor({ governor: null })
    expect(writes).toEqual([
      { deny: [activeId], exclusive: [[activeId, pendingId]] },
      undefined,
    ])
  })
})
