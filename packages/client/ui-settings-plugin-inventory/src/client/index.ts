/** Host plugin inventory and marketplace registered into Web Settings. */

import type { ConnectionHandle } from '@deepseek-ai/dsh-client-connection/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import pluginInventoryRemote from '@deepseek-ai/dsh-host-plugin-inventory/remote'
import { PluginInventorySettingsTab, type PluginInventorySettingsTabInjected } from './PluginInventorySettingsTab.tsx'
import {
  PluginMarketplaceSettingsTab,
  type MarketplaceSnapshot,
  type PluginMarketplaceSettingsTabInjected,
} from './PluginMarketplaceSettingsTab.tsx'
import { en, zh, type PluginInventoryLocaleKey } from './locales.ts'

export type { PluginInventorySettingsTabInjected, PluginInventorySettingsTabProps } from './PluginInventorySettingsTab.tsx'
export type {
  MarketplaceCategory,
  MarketplacePlugin,
  MarketplaceSnapshot,
  PluginMarketplaceSettingsTabInjected,
  PluginMarketplaceSettingsTabProps,
} from './PluginMarketplaceSettingsTab.tsx'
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
export const inject = ['slots', 'locale', 'connection', 'remote']

const GITHUB_TOKEN = 'GITHUB_TOKEN'

function marketplaceError(method: string, error: { readonly code: string; readonly message: string }): Error {
  return new Error(`pluginInventory.${method} failed: ${error.code}: ${error.message}`)
}

/** Contribute the lazy inventory tab to the Plugins settings section. */
export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  const disposeRemote = await ctx.remote.$mount(pluginInventoryRemote)
  const pluginInventory = ctx.get('remote.pluginInventory')
  if (pluginInventory === undefined) {
    await disposeRemote()
    throw new Error('pluginInventory Remote namespace did not start')
  }
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-settings-plugin-inventory: dictionaries')

  const t = ctx.locale.bind(NS)
  const { api } = ctx.get('connection') as ConnectionHandle
  const list: PluginInventorySettingsTabInjected['list'] = async () => {
    const result = await pluginInventory.list()
    if (!result.ok) {
      throw new Error(`pluginInventory.list failed: ${result.error.code}: ${result.error.message}`)
    }
    return result.value
  }
  const injected = (): PluginInventorySettingsTabInjected => ({ list })

  const readMarketplace = async (refresh: boolean): Promise<MarketplaceSnapshot> => {
    const result = await pluginInventory.marketplace({ refresh })
    if (!result.ok) throw marketplaceError('marketplace', result.error)
    return result.value
  }
  let marketplaceCache: Promise<MarketplaceSnapshot> | undefined
  const marketplace: PluginMarketplaceSettingsTabInjected['marketplace'] = () =>
    marketplaceCache ??= readMarketplace(false)
  const retryMarketplace: PluginMarketplaceSettingsTabInjected['retryMarketplace'] = () =>
    marketplaceCache = readMarketplace(true)
  const install: PluginMarketplaceSettingsTabInjected['install'] = async (pluginId, catalogRevision) => {
    const result = await pluginInventory.installMarketplacePlugin({ pluginId, catalogRevision })
    if (!result.ok) throw marketplaceError('installMarketplacePlugin', result.error)
  }
  const describeGitHubCredential: PluginMarketplaceSettingsTabInjected['describeGitHubCredential'] = async () => {
    const response = await api.credentials.describe({ refs: [GITHUB_TOKEN] })
    if (!response.result.ok) throw new Error(response.result.error.message)
    const credential = response.result.value.credentials[GITHUB_TOKEN]
    return { configured: credential?.configured ?? false, writable: credential?.writable ?? true }
  }
  const setGitHubCredential: PluginMarketplaceSettingsTabInjected['setGitHubCredential'] = async (token) => {
    const response = await api.credentials.set({ ref: GITHUB_TOKEN, value: token })
    if (!response.result.ok) throw new Error(response.result.error.message)
  }
  const viewerStars: PluginMarketplaceSettingsTabInjected['viewerStars'] = async () => {
    const result = await pluginInventory.viewerStars()
    if (!result.ok) throw marketplaceError('viewerStars', result.error)
    return result.value.pluginIds
  }
  const setStar: PluginMarketplaceSettingsTabInjected['setStar'] = async (pluginId, starred) => {
    const result = await pluginInventory.setMarketplaceStar({ pluginId, starred })
    if (!result.ok) throw marketplaceError('setMarketplaceStar', result.error)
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
    name: 'settings.plugins.tab',
    id: 'marketplace',
    order: 15,
    label: () => t('marketplaceTab'),
    locale: NS,
    inject: () => ({
      marketplace, retryMarketplace, install, describeGitHubCredential,
      setGitHubCredential, viewerStars, setStar,
    }),
  }, PluginMarketplaceSettingsTab))
  return disposeRemote
}
