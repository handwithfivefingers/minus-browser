import { describe, expect, it } from 'vitest'

import { Tab } from '~/renderer/main-window/src/interfaces'

import { findInlineCompletion } from '../autocomplete'

const NOW = 1_800_000_000_000

const tabs = [{ id: 't1', title: 'ABC page 2', url: 'https://abc.com/2' }] as Tab[]

const history = [
  { id: 'h1', title: 'XYZ page 1', url: 'https://xyz.com/1', favicon: '', timestamp: NOW - 3600_000, visitCount: 10 },
  { id: 'h2', title: 'XYZ page 2', url: 'https://xyz.com/2', favicon: '', timestamp: NOW - 7200_000, visitCount: 2 },
]

const find = (query: string, overrides: Partial<Parameters<typeof findInlineCompletion>[0]> = {}) =>
  findInlineCompletion({ query, tabs, history, activeTabId: 't1', now: NOW, ...overrides })

describe('findInlineCompletion (browser-style inline autocomplete)', () => {
  it('completes xyz.com to the most frequent history URL xyz.com/1', () => {
    expect(find('xyz.com')).toMatchObject({
      text: 'xyz.com/1',
      suffix: '/1',
      url: 'https://xyz.com/1',
      source: 'history',
    })
  })

  it('respects explicit schemes and typed slashes', () => {
    expect(find('https://xyz.com')).toMatchObject({ text: 'https://xyz.com/1', suffix: '/1' })
    expect(find('xyz.com/')).toMatchObject({ text: 'xyz.com/1', suffix: '1' })
  })

  it('does not complete search-like input, exact matches, or different hosts', () => {
    expect(find('vitest')).toBeNull()
    expect(find('xyz.com/1')).toBeNull()
    expect(find('xyz.co')).toBeNull()
    expect(find('xyz.com', { history: [{ ...history[0], url: 'https://xyz.com.evil.com/1' }] })).toBeNull()
  })

  it('can be suppressed after Tab acceptance or Delete', () => {
    expect(find('xyz.com', { suppressFor: 'xyz.com' })).toBeNull()
  })

  it('falls back to newer/less frequent candidate when the top one is absent', () => {
    expect(find('xyz.com', { history: [history[1]] })).toMatchObject({
      text: 'xyz.com/2',
      url: 'https://xyz.com/2',
    })
  })
})
