// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PluginMarketplaceSettingsTab,
  type MarketplaceSnapshot,
  type PluginMarketplaceSettingsTabInjected,
  type PluginMarketplaceSettingsTabProps,
} from '../src/client/PluginMarketplaceSettingsTab.tsx'
import { en, type PluginInventoryLocaleKey } from '../src/client/locales.ts'

afterEach(cleanup)

const t = ((key: PluginInventoryLocaleKey): string => en[key]) as PluginMarketplaceSettingsTabProps['t']

const SNAPSHOT: MarketplaceSnapshot = {
  categories: [
    { id: 'search', zh: '搜索', en: 'Search' },
    { id: 'security', zh: '安全', en: 'Security' },
  ],
  entries: [
    {
      pluginId: 'security-guard' as MarketplaceSnapshot['entries'][number]['pluginId'], name: 'Security Guard', owner: 'safe-dev', repository: 'safe-dev/guard',
      repositoryUrl: 'https://github.com/safe-dev/guard', packageName: '@plugins/security-guard',
      installation: 'npm', categoryId: 'security',
      description: { zh: '检查权限和风险', en: 'Checks permissions and risk' },
      stars: 900, downloads: 1000, addedAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-08-01T00:00:00.000Z', hotScore: 10, installed: false,
    },
    {
      pluginId: 'web-research' as MarketplaceSnapshot['entries'][number]['pluginId'], name: 'Web Research', owner: 'search-dev', repository: 'search-dev/research',
      repositoryUrl: 'https://github.com/search-dev/research', packageName: '@plugins/web-research',
      installation: 'github', categoryId: 'search',
      description: { zh: '搜索网页并整理资料', en: 'Searches the web and organizes research' },
      stars: 100, downloads: 5000, addedAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-08-26T00:00:00.000Z', hotScore: 99, installed: false,
    },
  ],
  fetchedAt: '2026-08-27T00:00:00.000Z',
  registryUpdatedAt: '2026-08-26T00:00:00.000Z',
  catalogRevision: 'a'.repeat(64),
  stale: false,
  githubEnrichment: 'partial',
}

function operations(overrides: Partial<PluginMarketplaceSettingsTabInjected> = {}): PluginMarketplaceSettingsTabInjected {
  return {
    marketplace: vi.fn().mockResolvedValue(SNAPSHOT),
    retryMarketplace: vi.fn().mockResolvedValue(SNAPSHOT),
    install: vi.fn().mockResolvedValue(undefined),
    describeGitHubCredential: vi.fn().mockResolvedValue({ configured: false, writable: true }),
    setGitHubCredential: vi.fn().mockResolvedValue(undefined),
    viewerStars: vi.fn().mockResolvedValue([]),
    setStar: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

function props(injected: PluginMarketplaceSettingsTabInjected): PluginMarketplaceSettingsTabProps {
  return { ...injected, t } as PluginMarketplaceSettingsTabProps
}

function cardIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll<HTMLElement>('[data-marketplace-plugin]')]
    .map(element => element.dataset['marketplacePlugin'] as string)
}

describe('PluginMarketplaceSettingsTab', () => {
  it('filters and sorts a cached snapshot, including deterministic local requirement matching', async () => {
    const injected = operations()
    const view = render(<PluginMarketplaceSettingsTab {...props(injected)} />)
    await screen.findByRole('heading', { name: en.marketplaceCatalog })

    expect(cardIds(view.container)).toEqual(['security-guard', 'web-research'])
    fireEvent.change(screen.getByRole('combobox', { name: en.sortBy }), { target: { value: 'hot' } })
    expect(cardIds(view.container)).toEqual(['web-research', 'security-guard'])
    fireEvent.change(screen.getByRole('combobox', { name: en.sortBy }), { target: { value: 'updated' } })
    expect(cardIds(view.container)).toEqual(['web-research', 'security-guard'])

    fireEvent.change(screen.getByRole('combobox', { name: en.category }), { target: { value: 'security' } })
    expect(cardIds(view.container)).toEqual(['security-guard'])
    fireEvent.change(screen.getByRole('combobox', { name: en.category }), { target: { value: 'all' } })

    fireEvent.change(screen.getByRole('textbox', { name: en.needInput }), {
      target: { value: 'I need to search the web and organize research' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.findPlugins }))
    expect(cardIds(view.container)).toEqual(['web-research', 'security-guard'])
    expect(view.container.querySelector('[data-relevance]')?.getAttribute('data-relevance')).not.toBe('0')

    expect(injected.marketplace).toHaveBeenCalledOnce()
    expect(injected.describeGitHubCredential).not.toHaveBeenCalled()
    expect(injected.viewerStars).not.toHaveBeenCalled()
  })

  it('keeps GitHub optional until a star click, then resumes that star after connection', async () => {
    const injected = operations()
    render(<PluginMarketplaceSettingsTab {...props(injected)} />)
    await screen.findByText('Security Guard')

    fireEvent.click(screen.getAllByRole('button', { name: en.install })[0]!)
    expect(screen.getByText('safe-dev/guard')).toBeTruthy()
    expect(screen.getAllByText('@plugins/security-guard')).toHaveLength(2)
    expect(screen.getByText(en.installSourceNpm)).toBeTruthy()
    expect(screen.getByText(en.installRisk)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.confirmInstall }))
    await waitFor(() => {
      expect(injected.install).toHaveBeenCalledWith('security-guard', 'a'.repeat(64))
    })
    expect(injected.describeGitHubCredential).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByRole('button', { name: en.starPlugin })[0]!)
    await screen.findByRole('dialog', { name: en.connectGitHubTitle })
    expect(injected.describeGitHubCredential).toHaveBeenCalledOnce()
    expect(injected.setGitHubCredential).not.toHaveBeenCalled()
    expect(injected.viewerStars).not.toHaveBeenCalled()
    expect(injected.setStar).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: en.notNow }))
    expect(screen.queryByRole('dialog', { name: en.connectGitHubTitle })).toBeNull()
    expect(injected.setGitHubCredential).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByRole('button', { name: en.starPlugin })[0]!)
    await screen.findByRole('dialog', { name: en.connectGitHubTitle })
    fireEvent.change(screen.getByLabelText(en.githubToken), { target: { value: 'github-token' } })
    fireEvent.click(screen.getByRole('button', { name: en.connectGitHub }))
    await waitFor(() => {
      expect(injected.setGitHubCredential).toHaveBeenCalledWith('github-token')
      expect(injected.viewerStars).toHaveBeenCalledOnce()
      expect(injected.setStar).toHaveBeenCalledWith('security-guard', true)
    })
    expect(screen.queryByRole('dialog', { name: en.connectGitHubTitle })).toBeNull()
    expect(screen.getAllByRole('button', { name: en.unstarPlugin })[0]?.getAttribute('aria-pressed')).toBe('true')
  })

  it('shows card-local install progress and failure', async () => {
    const deferred = Promise.withResolvers<undefined>()
    const install = vi.fn(() => deferred.promise)
    const injected = operations({ install })
    render(<PluginMarketplaceSettingsTab {...props(injected)} />)
    await screen.findByText('Security Guard')

    fireEvent.click(screen.getAllByRole('button', { name: en.install })[0]!)
    fireEvent.click(screen.getByRole('button', { name: en.confirmInstall }))
    expect((await screen.findByRole('button', { name: en.actionPending })).hasAttribute('disabled')).toBe(true)
    await act(async () => { deferred.reject(new Error('installer unavailable')) })
    expect((await screen.findByRole('alert')).textContent).toContain('installer unavailable')
    expect(screen.getAllByRole('button', { name: en.install })[0]?.hasAttribute('disabled')).toBe(false)
  })
})
