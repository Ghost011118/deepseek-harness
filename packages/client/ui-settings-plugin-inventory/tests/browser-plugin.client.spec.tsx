// @vitest-environment jsdom
import { Context, Service } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { resolveSlotLabel } from '@deepseek-ai/dsh-client-ui-slots'
import { usePinnedBrowserLanguages } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject, NS } from '../src/client/index.ts'
import { PluginGovernorSettingsTab, type PluginGovernorSettingsTabProps } from '../src/client/PluginGovernorSettingsTab.tsx'
import { PluginInventorySettingsTab } from '../src/client/PluginInventorySettingsTab.tsx'
import type { PluginInventorySettingsTabInjected } from '../src/client/PluginInventorySettingsTab.tsx'

usePinnedBrowserLanguages('zh-CN')
afterEach(cleanup)

const EMPTY = { entries: [] }
type ListResult =
  | { readonly ok: true; readonly value: typeof EMPTY }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

const managementMessages: Partial<Record<string, string>> = {
  loading: '加载中', error: '读取失败', governorHint: '管理规则', exclusiveGroups: '互斥组',
  exclusivePlaceholder: 'id-a, id-b', restartRequired: '下次受控重启生效', saveGovernor: '保存',
  saving: '保存中', saveFailed: '保存失败',
  trialApply: '保存', governorTitle: '插件启用管理', advanced: '高级冲突规则', advancedId: '插件标识',
  enabledTag: '已启用', disabledTag: '已停用', lastTrial: '最近试运行', unknown: '未知', restorePrevious: '恢复上一版并试运行',
  whitelistSection: '白名单', ordinarySection: '其他插件', whitelistLabel: '加入白名单', removeWhitelist: '移出白名单', whitelistHint: '优先规则', whitelistTag: '白名单',
  priorityLabel: '冲突优先级', priorityHint: '优先级说明',
}

function managementProps(
  governor: PluginGovernorSettingsTabProps['governor'],
  saveGovernor: PluginGovernorSettingsTabProps['saveGovernor'],
): PluginGovernorSettingsTabProps {
  return {
    governor,
    saveGovernor,
    t: key => managementMessages[key] ?? key,
  } as PluginGovernorSettingsTabProps
}

async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  const locale = new LocaleRuntime(ctx)
  ctx.provide('locale', locale)
  class RemoteService extends Service {
    constructor(serviceCtx: Context) {
      super(serviceCtx, 'remote')
    }
  }
  new RemoteService(ctx)
  const list = vi.fn<() => Promise<ListResult>>()
    .mockResolvedValue({ ok: true, value: EMPTY })
  const governor = vi.fn().mockResolvedValue({ ok: true, value: { governor: null, entries: [], restartRequired: true } })
  const saveGovernor = vi.fn().mockResolvedValue({ ok: true, value: { governor: null, entries: [], restartRequired: true } })
  ctx.provide('remote.pluginInventory', { list, governor, saveGovernor })
  return { ctx, slots: ctx.get('slots') as SlotRegistry, locale, list, governor, saveGovernor }
}

function declare(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'root',
    children: { 'settings.plugins.tab': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

describe('ui-settings-plugin-inventory browser plugin', () => {
  it('declares only the services used by the Settings Remote contribution', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.pluginInventory'])
  })

  it('registers a localized tab without reading the Remote eagerly', async () => {
    const b = await bench()
    declare(b.slots)
    await b.ctx.plugin({ inject: [...inject], apply }).await()

    const entry = b.slots.entries('settings.plugins.tab')[0]!
    expect(entry.component).toBe(PluginInventorySettingsTab)
    expect(entry.options).toMatchObject({ id: 'all', order: 10 })
    expect(entry.locale).toBe(NS)
    expect(resolveSlotLabel(entry.options.label)).toBe('插件列表')
    expect(b.list).not.toHaveBeenCalled()

    const injected = (entry.inject as unknown as () => PluginInventorySettingsTabInjected)()
    await expect(injected.list()).resolves.toEqual(EMPTY)
    expect(b.list).toHaveBeenCalledOnce()
    b.list.mockResolvedValueOnce({ ok: false, error: { code: 'REMOTE_ERROR', message: 'unavailable' } })
    await expect(injected.list()).rejects.toThrow('pluginInventory.list failed: REMOTE_ERROR: unavailable')
    const manage = b.slots.entries('settings.plugins.tab')[1]!
    expect(manage.component).toBe(PluginGovernorSettingsTab)
    expect(resolveSlotLabel(manage.options.label)).toBe('插件管理')
    expect(b.governor).not.toHaveBeenCalled()
    await b.ctx.fiber.dispose()
  })

  it('follows locale and recovers across late declaration and declarer reload', async () => {
    const b = await bench()
    const fiber = b.ctx.plugin({ inject: [...inject], apply })
    await fiber.await()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)

    const stop = declare(b.slots)
    await vi.waitFor(() => { expect(b.slots.entries('settings.plugins.tab')).toHaveLength(2) })
    b.locale.setLocale('en')
    expect(resolveSlotLabel(b.slots.entries('settings.plugins.tab')[0]!.options.label)).toBe('Plugin list')

    stop()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)
    declare(b.slots)
    await vi.waitFor(() => {
      expect(b.slots.entries('settings.plugins.tab')[0]?.component).toBe(PluginInventorySettingsTab)
    })

    await fiber.dispose()
    expect(b.slots.entries('settings.plugins.tab')).toHaveLength(0)
    expect(() => b.locale.register(NS, 'zh', {})).not.toThrow()
    await b.ctx.fiber.dispose()
  })

  it('loads, edits, and saves Profile admission rules through the management tab', async () => {
    const governor = vi.fn().mockResolvedValue({
      governor: { allow: ['first', 'second'], priorities: { first: 2, second: 2 } },
      entries: [
        { entryId: 'first', moduleName: 'cordis:first', priority: 2, enabled: true, fiberPhase: 'active' },
        { entryId: 'second', moduleName: 'cordis:second', priority: 2, enabled: true, fiberPhase: 'active' },
      ],
      restartRequired: true,
    })
    const saveGovernor = vi.fn().mockResolvedValue({
      governor: { allow: ['first', 'second'], deny: ['first'], priorities: { first: 2, second: 2 } },
      entries: [],
      restartRequired: true,
    })
    render(<PluginGovernorSettingsTab {...managementProps(governor, saveGovernor)} />)

    await screen.findByText('提供 first 相关功能')
    fireEvent.click(screen.getAllByRole('checkbox')[0]!)
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await vi.waitFor(() => {
      expect(saveGovernor).toHaveBeenCalledWith({
        allow: ['first', 'second'], deny: ['first'], priorities: { first: 2, second: 2 },
      })
    })
    expect(screen.getByText('下次受控重启生效')).toBeTruthy()
  })

  it('shows a save error without hiding the active rules', async () => {
    render(<PluginGovernorSettingsTab {...managementProps(
      () => Promise.resolve({ governor: null, entries: [], restartRequired: true }),
      () => Promise.reject(new Error('unavailable')),
    )} />)
    await screen.findByText('管理规则')
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect((await screen.findByRole('alert')).textContent).toContain('保存失败')
  })

  it('keeps a white-listed plugin out of the ordinary deny list', async () => {
    const governor = vi.fn().mockResolvedValue({
      governor: null,
      entries: [{ entryId: 'first', moduleName: 'cordis:first', priority: 2, enabled: true, fiberPhase: 'active' }],
      restartRequired: true,
    })
    const saveGovernor = vi.fn().mockResolvedValue({ governor: { whitelist: ['first'], priorities: { first: 2 } }, entries: [], restartRequired: true })
    render(<PluginGovernorSettingsTab {...managementProps(governor, saveGovernor)} />)

    await screen.findByText('提供 first 相关功能')
    fireEvent.click(screen.getAllByRole('checkbox')[1]!)
    expect(screen.getByRole('heading', { name: '白名单' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '其他插件' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await vi.waitFor(() => expect(saveGovernor).toHaveBeenCalledWith({ deny: [], whitelist: ['first'], priorities: { first: 2 } }))
  })

  it('saves a user-selected conflict priority', async () => {
    const governor = vi.fn().mockResolvedValue({
      governor: null,
      entries: [{ entryId: 'search', moduleName: 'cordis:web-search', priority: 2, enabled: true, fiberPhase: 'active' }],
      restartRequired: true,
    })
    const saveGovernor = vi.fn().mockResolvedValue({ governor: null, entries: [], restartRequired: true })
    render(<PluginGovernorSettingsTab {...managementProps(governor, saveGovernor)} />)

    await screen.findByText('提供搜索与信息检索能力')
    fireEvent.change(screen.getByRole('combobox', { name: 'cordis:web-search 冲突优先级' }), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await vi.waitFor(() => expect(saveGovernor).toHaveBeenCalledWith({ deny: [], priorities: { search: 0 } }))
  })
})
