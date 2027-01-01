import { describe, expect, it } from 'vitest'

import { Tab } from '~/renderer/main-window/src/interfaces'

import { buildSpotlightActions } from '../actions'

const NOW = 1_800_000_000_000

const tabs: Tab[] = [
  { id: 't1', title: 'GitHub - minus-browser', url: 'https://github.com/handwithfivefingers/minus-browser' },
  { id: 't2', title: 'Vite Documentation', url: 'https://vite.dev/guide/' },
] as Tab[]

const history = [
  { id: 'h1', title: 'Vitest', url: 'https://vitest.dev', favicon: '', timestamp: NOW - 3600_000, visitCount: 12 },
  {
    id: 'h2',
    title: 'Old exact match',
    url: 'https://example.com',
    favicon: '',
    timestamp: NOW - 86400_000 * 40,
    visitCount: 1,
  },
]

const build = (overrides: Partial<Parameters<typeof buildSpotlightActions>[0]> = {}) =>
  buildSpotlightActions({ query: '', tabs, history, now: NOW, activeTabId: 't1', ...overrides })

describe('buildSpotlightActions (Zen-like omnibox flow)', () => {
  it('puts default web search first for a single-word query and never emits "Go to" for it', () => {
    const { actions } = build({ query: 'vitest' })
    expect(actions[0].id).toBe('search:vitest')
    expect(actions[0].command).toEqual({
      type: 'navigateCurrentTab',
      url: 'https://www.google.com/search?q=vitest',
      searchTerm: 'vitest',
    })
    expect(actions.some((a) => a.id.startsWith('goto:'))).toBe(false)
    expect(actions.some((a) => a.id.startsWith('search-new-tab:'))).toBe(true)
    // Exact history match ranks above secondary suggestions.
    const historyIdx = actions.findIndex((a) => a.id.startsWith('history:h1'))
    const secondaryIdx = actions.findIndex((a) => a.id.startsWith('search-new-tab:'))
    expect(historyIdx).toBeGreaterThan(0)
    expect(historyIdx).toBeLessThan(secondaryIdx)
  })

  it('puts typed URL first for domain-like input', () => {
    const { actions } = build({ query: 'example.com' })
    expect(actions[0].id).toBe('goto:https://example.com')
    expect(actions.some((a) => a.id === 'search:example.com')).toBe(true)
  })

  it('reloads active tab on exact URL and switches to other open tabs without duplicate Go to', () => {
    const { actions: reload } = build({ query: 'https://github.com/handwithfivefingers/minus-browser' })
    expect(reload[0]).toMatchObject({ id: 'reload:active', command: { type: 'reload', tabId: 't1' } })

    const { actions: switchTab } = build({ query: 'https://vite.dev/guide/' })
    expect(switchTab[0]).toMatchObject({ id: 'tab:t2', command: { type: 'switchTab', tabId: 't2' } })
    expect(switchTab.some((a) => a.id.startsWith('goto:'))).toBe(false)
  })

  it('matches open http tab when user types bare domain, avoiding duplicate navigation', () => {
    const httpTabs = [{ id: 't3', title: 'Example', url: 'http://example.com' }] as Tab[]
    const { actions } = build({ query: 'example.com', tabs: httpTabs, activeTabId: undefined })
    expect(actions[0]).toMatchObject({ id: 'tab:t3', badge: 'Switch to tab' })
    expect(actions.some((a) => a.id.startsWith('goto:'))).toBe(false)
  })

  it('uses the 300 newest history entries, not the oldest 300', () => {
    const many = Array.from({ length: 400 }, (_, i) => ({
      id: `old-${i}`,
      title: i === 0 ? 'Ancient vitest page' : `Old page ${i}`,
      url: i === 0 ? 'https://ancient-vitest.example' : `https://old-${i}.example`,
      favicon: '',
      timestamp: NOW - (400 - i) * 86400_000,
      visitCount: 1,
    }))
    const { actions } = build({ query: 'ancient', history: many })
    expect(actions.some((a) => a.label === 'Ancient vitest page')).toBe(false)

    const fresh = Array.from({ length: 400 }, (_, i) => ({
      id: `fresh-${i}`,
      title: i === 0 ? 'Fresh vitest page' : `Fresh page ${i}`,
      url: i === 0 ? 'https://fresh-vitest.example' : `https://fresh-${i}.example`,
      favicon: '',
      timestamp: NOW - i * 60_000,
      visitCount: 1,
    }))
    const { actions: freshActions } = build({ query: 'fresh vitest', history: fresh })
    expect(freshActions.some((a) => a.label === 'Fresh vitest page')).toBe(true)
  })

  it('ranks recent/frequently visited history above older entries', () => {
    const entries = [
      {
        id: 'recent',
        title: 'Vitest docs',
        url: 'https://recent.example/vitest',
        favicon: '',
        timestamp: NOW - 3600_000,
        visitCount: 2,
      },
      {
        id: 'popular',
        title: 'Vitest guide',
        url: 'https://popular.example/vitest',
        favicon: '',
        timestamp: NOW - 86400_000 * 20,
        visitCount: 30,
      },
    ]
    const { actions } = build({ query: 'vitest', history: entries })
    const recentIdx = actions.findIndex((a) => a.id.startsWith('history:recent'))
    const popularIdx = actions.findIndex((a) => a.id.startsWith('history:popular'))
    expect(recentIdx).toBeLessThan(popularIdx)
  })

  it('shows recent history (newest first) and recent searches when the bar is empty', () => {
    const { actions } = build({ query: '', recentSearches: ['react hooks'] })
    expect(actions[0].id).toBe('history:h1:0')
    expect(actions.some((a) => a.id === 'recent-search:react hooks:0')).toBe(true)
    expect(actions.some((a) => a.id === 'tab:t1')).toBe(false) // current tab excluded
    expect(actions.some((a) => a.id === 'tab:t2')).toBe(true)
  })

  it('supports Zen site-search activation and engine-scoped queries', () => {
    const { actions: activation } = build({ query: '@yt' })
    expect(activation[0]).toMatchObject({ command: { type: 'activateEngine', keyword: '@youtube' } })

    const { actions: siteSearch } = build({ query: '@yt react hooks' })
    expect(siteSearch[0]).toMatchObject({
      command: {
        type: 'navigateCurrentTab',
        url: 'https://www.youtube.com/results?search_query=react%20hooks',
        searchTerm: 'react hooks',
      },
      badge: 'YouTube',
    })
  })
})
