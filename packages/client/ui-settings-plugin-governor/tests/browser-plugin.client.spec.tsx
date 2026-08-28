// @vitest-environment jsdom
import { Context, Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply as inventoryApply, inject as inventoryInject } from '../../ui-settings-plugin-inventory/src/client/index.ts'
import { apply as governorApply, inject as governorInject, NS } from '../src/client/index.ts'
import { PluginGovernorSettingsTab } from '../src/client/PluginGovernorSettingsTab.tsx'
import type { PluginGovernorSettingsTabInjected, PluginGovernorSettingsTabProps } from '../src/client/PluginGovernorSettingsTab.tsx'
import { en } from '../src/client/locales.ts'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  class RemoteService extends Service {
    constructor(serviceCtx: Context) { super(serviceCtx, 'remote') }
  }
  const mount = vi.fn(async () => async () => {})
  Object.assign(new RemoteService(ctx), { $mount: mount })
  const snapshot = vi.fn().mockResolvedValue({ ok: true, value: { governor: null, entries: [], restartRequired: true } })
  const save = vi.fn().mockResolvedValue({ ok: true, value: { governor: null, entries: [], restartRequired: true } })
  const history = vi.fn().mockResolvedValue({ ok: true, value: [] })
  const restore = vi.fn().mockResolvedValue({ ok: true, value: { transactionId: 'restore-1', restartRequired: true } })
  ctx.provide('remote.pluginGovernor', { snapshot, save, history, restore })
  ctx.provide('remote.pluginInventory', {
    list: vi.fn().mockResolvedValue({ ok: true, value: { entries: [] } }),
    marketplace: vi.fn().mockResolvedValue({ ok: true, value: {
      entries: [], categories: [], fetchedAt: '2026-08-27T00:00:00.000Z',
      registryUpdatedAt: '2026-08-27T00:00:00.000Z', catalogRevision: 'a'.repeat(64),
      stale: false, githubEnrichment: 'partial',
    } }),
    installMarketplacePlugin: vi.fn(), viewerStars: vi.fn(), setMarketplaceStar: vi.fn(),
  })
  ctx.provide('connection', { api: { credentials: { describe: vi.fn(), set: vi.fn() } } })
  const slots = ctx.get('slots') as SlotRegistry
  slots.register({ name: 'root', children: { 'settings.plugins.tab': { kind: 'list', scope: 'root' } } } as never, () => null)
  return { ctx, slots, snapshot, save, history, restore, mount }
}

describe('ui-settings-plugin-governor browser plugin', () => {
  it('depends only on the independent governor Remote', () => {
    expect(governorInject).toEqual(['slots', 'locale', 'remote'])
    expect(governorInject).not.toContain('remote.pluginInventory')
  })

  it('works alone and keeps all governor reads lazy', async () => {
    const b = await bench()
    await b.ctx.plugin({ inject: [...governorInject], apply: governorApply }).await()
    expect(b.mount).toHaveBeenCalledOnce()
    const entries = b.slots.entries('settings.plugins.tab')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.component).toBe(PluginGovernorSettingsTab)
    expect(entries[0]?.options).toMatchObject({ id: 'manage', order: 20 })
    expect(entries[0]?.locale).toBe(NS)
    expect(resolveSlotLabel(entries[0]!.options.label)).toBe('插件管理')
    expect(b.snapshot).not.toHaveBeenCalled()
    const injected = (entries[0]!.inject as unknown as () => PluginGovernorSettingsTabInjected)()
    await expect(injected.governor()).resolves.toMatchObject({ governor: null, restartRequired: true })
    expect(b.snapshot).toHaveBeenCalledOnce()
    await b.ctx.fiber.dispose()
  })

  it('coexists with inventory and marketplace without replacing either tab', async () => {
    const b = await bench()
    await b.ctx.plugin({ inject: [...inventoryInject], apply: inventoryApply }).await()
    await b.ctx.plugin({ inject: [...governorInject], apply: governorApply }).await()
    expect(b.mount).toHaveBeenCalledTimes(2)
    expect(b.slots.entries('settings.plugins.tab').map(entry => entry.options.id)).toEqual(['all', 'marketplace', 'manage'])
    expect(b.snapshot).not.toHaveBeenCalled()
    await b.ctx.fiber.dispose()
  })

  it('edits, clears, and saves exclusive groups independently', async () => {
    const governor = vi.fn().mockResolvedValue({
      governor: { exclusive: [['first', 'second']] },
      entries: [
        { entryId: 'first', moduleName: 'cordis:first', priority: 2, enabled: true, fiberPhase: 'active' },
        { entryId: 'second', moduleName: 'cordis:second', priority: 2, enabled: false, fiberPhase: null },
      ],
      restartRequired: true,
    })
    const saveGovernor = vi.fn().mockImplementation(async policy => ({
      governor: policy, entries: [], restartRequired: true,
    }))
    const t = ((key: keyof typeof en) => en[key]) as PluginGovernorSettingsTabProps['t']
    render(<PluginGovernorSettingsTab {...({ governor, saveGovernor, t } as PluginGovernorSettingsTabProps)} />)

    const editor = await screen.findByRole('textbox', { name: en.exclusiveGroups })
    expect((editor as HTMLTextAreaElement).value).toBe('first, second')
    fireEvent.change(editor, { target: { value: 'first, second\nsecond, third' } })
    fireEvent.click(screen.getByRole('button', { name: en.trialApply }))
    await waitFor(() => expect(saveGovernor).toHaveBeenLastCalledWith(expect.objectContaining({
      exclusive: [['first', 'second'], ['second', 'third']],
    })))

    fireEvent.change(editor, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: en.trialApply }))
    await waitFor(() => expect(saveGovernor).toHaveBeenLastCalledWith(expect.not.objectContaining({ exclusive: expect.anything() })))
  })
})
