import { describe, expect, it } from 'vitest'
import { composeEntries } from '@deepseek-ai/dsh-app-boot'
import { governedPatches } from '../src/profile-boot.ts'

const rows = [{
  insert: [
    { id: 'safe', name: 'safe-plugin' },
    { id: 'writer-a', name: 'writer-a' },
    { id: 'writer-b', name: 'writer-b' },
  ],
}]

describe('profile plugin governor', () => {
  it('keeps only allowlisted entries enabled', () => {
    const effective = composeEntries([governedPatches(rows, { allow: ['safe'] })])
    expect(effective.filter(row => row.disabled !== true).map(row => row.id)).toEqual(['safe'])
  })

  it('rejects a conflicting enabled group before boot', () => {
    expect(() => governedPatches(rows, { exclusive: [['writer-a', 'writer-b']] }))
      .toThrow('exclusive group has multiple enabled entries')
  })

  it('accepts an exclusive group after one member is denied', () => {
    const effective = composeEntries([governedPatches(rows, {
      deny: ['writer-b'],
      exclusive: [['writer-a', 'writer-b']],
    })])
    expect(effective.find(row => row.id === 'writer-b')?.disabled).toBe(true)
  })

  it('keeps a white-listed entry enabled even when allowlisting another entry', () => {
    const effective = composeEntries([governedPatches(rows, { allow: ['safe'], whitelist: ['writer-a'] })])
    expect(effective.filter(row => row.disabled !== true).map(row => row.id)).toEqual(['safe', 'writer-a'])
  })

  it('rejects a white-listed entry that is also denied', () => {
    expect(() => governedPatches(rows, { whitelist: ['safe'], deny: ['safe'] }))
      .toThrow('white-listed entry is also denied')
  })

  it('automatically keeps one recognized web-search provider', () => {
    const providers = [{ insert: [
      { id: 'search-exa', name: '@deepseek-ai/dsh-web-search-exa' },
      { id: 'search-perplexity', name: '@deepseek-ai/dsh-web-search-perplexity' },
    ] }]
    const effective = composeEntries([governedPatches(providers, {})])
    expect(effective.filter(row => row.disabled !== true).map(row => row.id)).toEqual(['search-exa'])
  })

  it('lets a white-listed recognized provider win automatic conflict routing', () => {
    const providers = [{ insert: [
      { id: 'search-exa', name: '@deepseek-ai/dsh-web-search-exa' },
      { id: 'search-perplexity', name: '@deepseek-ai/dsh-web-search-perplexity' },
    ] }]
    const effective = composeEntries([governedPatches(providers, { whitelist: ['search-perplexity'] })])
    expect(effective.filter(row => row.disabled !== true).map(row => row.id)).toEqual(['search-perplexity'])
  })

  it('uses the user-maintained priority table for automatic conflict routing', () => {
    const providers = [{ insert: [
      { id: 'search-exa', name: '@deepseek-ai/dsh-web-search-exa' },
      { id: 'search-perplexity', name: '@deepseek-ai/dsh-web-search-perplexity' },
    ] }]
    const effective = composeEntries([governedPatches(providers, {
      priorities: { 'search-exa': 3, 'search-perplexity': 0 },
    })])
    expect(effective.filter(row => row.disabled !== true).map(row => row.id)).toEqual(['search-perplexity'])
  })
})
