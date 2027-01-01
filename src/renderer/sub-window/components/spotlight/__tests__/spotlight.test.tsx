// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { setPayload } from '~/renderer/sub-window/payload-store'

import { SpotlightComponent } from '../index'

const TABS = [
  { id: 't1', title: 'GitHub - minus-browser', url: 'https://github.com/handwithfivefingers/minus-browser' },
  { id: 't2', title: 'Vite Documentation', url: 'https://vite.dev/guide/' },
]
const HISTORY = [
  { id: 'h1', title: 'Vitest', url: 'https://vitest.dev', favicon: '', timestamp: 1_800_000_000_000, visitCount: 12 },
  {
    id: 'h2',
    title: 'Old exact match',
    url: 'https://example.com',
    favicon: '',
    timestamp: 1_700_000_000_000,
    visitCount: 1,
  },
  {
    id: 'h3',
    title: 'XYZ page 1',
    url: 'https://xyz.com/1',
    favicon: '',
    timestamp: 1_799_000_000_000,
    visitCount: 10,
  },
]

const getLabels = () =>
  Array.from(document.querySelectorAll('button'))
    .map((b) => b.textContent?.trim() || '')
    .filter(Boolean)

describe('SpotlightComponent (Zen search flow)', () => {
  beforeEach(() => {
    cleanup()
    vi.clearAllMocks()
    Element.prototype.scrollIntoView = vi.fn()
    const api = (window as any).api
    api.INVOKE.mockImplementation((channel: string) => {
      if (channel === 'GET_TABS') return Promise.resolve(TABS)
      if (channel === 'GET_HISTORY') return Promise.resolve(HISTORY)
      return Promise.resolve(undefined)
    })
    api.LISTENER.mockReturnValue(() => undefined)
  })

  it('Ctrl+K search mode: single word searches Google by default (never "Go to")', async () => {
    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    render(<SpotlightComponent />)
    const input = await screen.findByPlaceholderText(/Search Google or enter a URL/i)
    await waitFor(() => expect(getLabels().some((l) => l.includes('Vitest'))).toBe(true))

    fireEvent.change(input, { target: { value: 'vitest' } })
    expect(getLabels()[0]).toContain('Search for "vitest"')
    expect(getLabels().some((l) => l.startsWith('Go to "vitest"'))).toBe(false)

    fireEvent.keyDown(input, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith(
      'VIEW_CHANGE_URL',
      expect.objectContaining({ url: 'https://www.google.com/search?q=vitest' })
    )
  })

  it('location mode prefills active URL and offers Reload first', async () => {
    setPayload({
      query: 'https://github.com/handwithfivefingers/minus-browser',
      activeTabId: 't1',
      mode: 'location',
    })
    render(<SpotlightComponent />)
    const input = await screen.findByPlaceholderText(/Search Google or enter a URL/i)
    await waitFor(() => expect(getLabels()[0]).toContain('Reload'))

    fireEvent.keyDown(input, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith('ON_RELOAD', { id: 't1' })
  })

  it('Tab activates Zen site-search aliases and searches that engine', async () => {
    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    render(<SpotlightComponent />)
    const input = await screen.findByPlaceholderText(/Search Google or enter a URL/i)

    fireEvent.change(input, { target: { value: '@yt' } })
    expect(getLabels()[0]).toContain('Search YouTube')
    fireEvent.keyDown(input, { key: 'Tab' })
    expect((input as HTMLInputElement).value).toBe('@yt ')
    expect(input.placeholder).toContain('Search YouTube')

    fireEvent.change(input, { target: { value: '@yt react hooks' } })
    expect(getLabels()[0]).toContain('Search YouTube for "react hooks"')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith(
      'VIEW_CHANGE_URL',
      expect.objectContaining({ url: 'https://www.youtube.com/results?search_query=react%20hooks' })
    )
  })

  it('URL-like input navigates to the typed address', async () => {
    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    render(<SpotlightComponent />)
    const input = await screen.findByPlaceholderText(/Search Google or enter a URL/i)

    fireEvent.change(input, { target: { value: 'example.com' } })
    expect(getLabels()[0]).toContain('Go to "example.com"')
    fireEvent.keyDown(input, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith(
      'VIEW_CHANGE_URL',
      expect.objectContaining({ url: 'https://example.com' })
    )
  })

  it('Escape preserves typed text for the next open (Zen persistent input)', async () => {
    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    const first = render(<SpotlightComponent />)
    const input = await screen.findByPlaceholderText(/Search Google or enter a URL/i)
    fireEvent.change(input, { target: { value: 'zen browser' } })
    fireEvent.keyDown(input, { key: 'Escape' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith('SPOTLIGHT_CLOSE')
    first.unmount()

    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    render(<SpotlightComponent />)
    const reopened = await screen.findByPlaceholderText(/Search Google or enter a URL/i)
    expect((reopened as HTMLInputElement).value).toBe('zen browser')

    // Selecting a search clears the remembered input.
    fireEvent.keyDown(reopened, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith(
      'VIEW_CHANGE_URL',
      expect.objectContaining({ url: 'https://www.google.com/search?q=zen%20browser' })
    )
  })

  it('inline autocomplete: xyz.com shows xyz.com/1 with /1 selected; Tab accepts, Enter visits /1', async () => {
    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    render(<SpotlightComponent />)
    const input = (await screen.findByPlaceholderText(/Search Google or enter a URL/i)) as HTMLInputElement

    fireEvent.change(input, { target: { value: 'xyz.com' } })
    expect(input.value).toBe('xyz.com/1')
    expect(input.selectionStart).toBe('xyz.com'.length)
    expect(input.selectionEnd).toBe('xyz.com/1'.length)
    expect(getLabels()[0]).toContain('Go to "xyz.com/1"')

    fireEvent.keyDown(input, { key: 'Tab' })
    expect(input.value).toBe('xyz.com/1')
    expect(input.selectionStart).toBe('xyz.com/1'.length)
    expect((window as any).api.EMIT).not.toHaveBeenCalledWith('VIEW_CHANGE_URL', expect.anything())

    fireEvent.keyDown(input, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith(
      'VIEW_CHANGE_URL',
      expect.objectContaining({ url: 'https://xyz.com/1' })
    )
  })

  it('Delete dismisses inline autocomplete so Enter goes to the typed root URL', async () => {
    setPayload({ query: '', activeTabId: 't1', mode: 'search' })
    render(<SpotlightComponent />)
    const input = (await screen.findByPlaceholderText(/Search Google or enter a URL/i)) as HTMLInputElement

    fireEvent.change(input, { target: { value: 'xyz.com' } })
    expect(input.value).toBe('xyz.com/1')
    fireEvent.keyDown(input, { key: 'Delete' })
    expect(input.value).toBe('xyz.com')
    expect(getLabels()[0]).toContain('Go to "xyz.com"')

    fireEvent.keyDown(input, { key: 'Enter' })
    expect((window as any).api.EMIT).toHaveBeenCalledWith(
      'VIEW_CHANGE_URL',
      expect.objectContaining({ url: 'https://xyz.com' })
    )
  })
})
