/** Read-only Host plugin inventory registered into Web Settings. */

import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { PluginInventorySettingsTab, type PluginInventorySettingsTabInjected } from './PluginInventorySettingsTab.tsx'
import { PluginGovernorSettingsTab, type PluginGovernorSettingsTabInjected } from './PluginGovernorSettingsTab.tsx'
import { en, zh, type PluginInventoryLocaleKey } from './locales.ts'

export type { PluginInventorySettingsTabInjected, PluginInventorySettingsTabProps } from './PluginInventorySettingsTab.tsx'
export type { PluginGovernorSettingsTabInjected, PluginGovernorSettingsTabProps } from './PluginGovernorSettingsTab.tsx'
export type { PluginInventoryLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Read-only Host plugin inventory copy. */
    'settings.pluginInventory': PluginInventoryLocaleKey
  }
}

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.pluginInventory'

/** Services required by the Settings registration and generated Remote face. */
export const inject = ['slots', 'locale', 'remote', 'remote.pluginInventory']

/** Contribute the lazy inventory tab to the Plugins settings section. */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-plugin-inventory: dictionaries')

  const t = ctx.locale.bind(NS)
  const list: PluginInventorySettingsTabInjected['list'] = async () => {
    const result = await ctx.remote.pluginInventory.list()
    if (!result.ok) {
      throw new Error(`pluginInventory.list failed: ${result.error.code}: ${result.error.message}`)
    }
    return result.value
  }
  const injected = (): PluginInventorySettingsTabInjected => ({ list })
  const governor: PluginGovernorSettingsTabInjected['governor'] = async () => {
    const result = await ctx.remote.pluginInventory.governor()
    if (!result.ok) throw new Error(`pluginInventory.governor failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const saveGovernor: PluginGovernorSettingsTabInjected['saveGovernor'] = async (policy) => {
    const result = await ctx.remote.pluginInventory.saveGovernor({ governor: policy })
    if (!result.ok) throw new Error(`pluginInventory.saveGovernor failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const governorHistory: PluginGovernorSettingsTabInjected['governorHistory'] = async () => {
    const result = await ctx.remote.pluginInventory.governorHistory()
    if (!result.ok) throw new Error(`pluginInventory.governorHistory failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const restoreGovernor: PluginGovernorSettingsTabInjected['restoreGovernor'] = async () => {
    const result = await ctx.remote.pluginInventory.restoreGovernor()
    if (!result.ok) throw new Error(`pluginInventory.restoreGovernor failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }

  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
    name: 'settings.plugins.tab',
    id: 'all',
    order: 10,
    label: () => t('tab'),
    locale: NS,
    inject: injected,
  }, PluginInventorySettingsTab))
  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
    name: 'settings.plugins.tab', id: 'manage', order: 20, label: () => t('governorTab'), locale: NS,
    inject: () => ({ governor, saveGovernor, governorHistory, restoreGovernor }),
  }, PluginGovernorSettingsTab))
}
