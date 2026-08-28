/** Profile plugin governance registered independently into Web Settings. */

import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import pluginGovernorRemote from '@deepseek-ai/dsh-host-plugin-governor/remote'
import { PluginGovernorSettingsTab, type PluginGovernorSettingsTabInjected } from './PluginGovernorSettingsTab.tsx'
import { en, zh, type PluginGovernorLocaleKey } from './locales.ts'

export type { PluginGovernorSettingsTabInjected, PluginGovernorSettingsTabProps } from './PluginGovernorSettingsTab.tsx'
export type { PluginGovernorLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    'settings.pluginGovernor': PluginGovernorLocaleKey
  }
}

export const NS = 'settings.pluginGovernor'
export const inject = ['slots', 'locale', 'remote']

export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(pluginGovernorRemote)
  const pluginGovernor = ctx.get('remote.pluginGovernor')
  if (pluginGovernor === undefined) {
    await disposeRemote()
    throw new Error('pluginGovernor Remote namespace did not start')
  }
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-plugin-governor: dictionaries')
  const t = ctx.locale.bind(NS)
  const governor: PluginGovernorSettingsTabInjected['governor'] = async () => {
    const result = await pluginGovernor.snapshot()
    if (!result.ok) throw new Error(`pluginGovernor.snapshot failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const saveGovernor: PluginGovernorSettingsTabInjected['saveGovernor'] = async (policy) => {
    const result = await pluginGovernor.save({ governor: policy })
    if (!result.ok) throw new Error(`pluginGovernor.save failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const governorHistory: PluginGovernorSettingsTabInjected['governorHistory'] = async () => {
    const result = await pluginGovernor.history()
    if (!result.ok) throw new Error(`pluginGovernor.history failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  const restoreGovernor: PluginGovernorSettingsTabInjected['restoreGovernor'] = async () => {
    const result = await pluginGovernor.restore()
    if (!result.ok) throw new Error(`pluginGovernor.restore failed: ${result.error.code}: ${result.error.message}`)
    return result.value
  }
  ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register({
    name: 'settings.plugins.tab',
    id: 'manage',
    order: 20,
    label: () => t('governorTab'),
    locale: NS,
    inject: () => ({ governor, saveGovernor, governorHistory, restoreGovernor }),
  }, PluginGovernorSettingsTab))
  return disposeRemote
}
