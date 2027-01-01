import Fuse from 'fuse.js'

import { Tab } from '~/renderer/main-window/src/interfaces'

import { SpotlightAction } from '../../types/spotlight'

import { InlineCompletion } from './autocomplete'
import { OmniboxClassification, ParsedEngineInput, classifyOmniboxInput, parseEngineInput } from './search-engine'
import { isSameHref, isSameTarget, normalizeForDedupe } from './utils'

const HISTORY_LIMIT = 300
const FUSE_OPTIONS = {
  keys: [
    { name: 'title', weight: 0.6 },
    { name: 'url', weight: 0.4 },
  ],
  threshold: 0.35,
  distance: 100,
  minMatchCharLength: 2,
  includeScore: true,
}

export type SpotlightCommand =
  | { type: 'reload'; tabId: string }
  | { type: 'switchTab'; tabId: string }
  | { type: 'activateEngine'; keyword: string }
  | { type: 'navigateCurrentTab'; url: string; searchTerm?: string }
  | { type: 'openInNewTab'; url: string; searchTerm?: string }
  | { type: 'createNewTab' }
  | { type: 'noop' }

export type SpotlightActionDescriptor = Omit<SpotlightAction, 'onSelect'> & { command: SpotlightCommand }

export interface SpotlightBuildInput {
  /** Displayed input (may include an inline autocompleted suffix). */
  query: string
  /** Text the user actually typed before autosuggestion. */
  typedQuery?: string
  inlineCompletion?: InlineCompletion | null
  tabs: Tab[]
  history: Array<{ id: string; url: string; title: string; timestamp: number; visitCount: number }>
  activeTabId?: string
  recentSearches?: string[]
  now?: number
}

export interface SpotlightBuildResult {
  actions: SpotlightActionDescriptor[]
  parsed: ParsedEngineInput
  classification: OmniboxClassification
  /** Term used to match local tabs/history (empty for bare engine aliases). */
  effectiveQuery: string
}

type MatchTier = 0 | 1 | 2 | 3 | 4

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const matchQuality = (text: string, query: string): { tier: MatchTier; score: number } => {
  if (!query) return { tier: 0, score: 0 }
  const lower = (text || '').toLowerCase()
  if (lower === query) return { tier: 4, score: 100 }
  if (lower.startsWith(query)) return { tier: 3, score: 85 }
  if (new RegExp(`(?:^|[\\s/._:@-])${escapeRegExp(query)}`).test(lower)) return { tier: 2, score: 72 }
  if (lower.includes(query)) return { tier: 1, score: 58 }
  return { tier: 0, score: 0 }
}

export const recencyBoost = (entry: SpotlightBuildInput['history'][number], now: number): number => {
  const ageDays = Math.max(0, (now - entry.timestamp) / 86400000)
  const recency = 1 / (1 + ageDays / 7)
  const visits = Math.min(Math.log2((entry.visitCount || 1) + 1), 6)
  return Math.round(recency * 60 + visits * 8)
}

const fuzzyMap = <T>(items: T[], query: string): Map<T, number> => {
  const map = new Map<T, number>()
  if (!query || query.length < 2) return map
  for (const result of new Fuse(items, FUSE_OPTIONS).search(query)) {
    map.set(result.item, result.score ?? 0.5)
  }
  return map
}

/**
 * Zen-inspired omnibox ranking:
 * 1. Default action (exact tab / reload / typed URL / web search) is first.
 * 2. Open tabs ("Switch to tab") outrank history, with prefix/word-boundary matches boosted.
 * 3. History is ranked by match quality + visit frequency + recency, newest first when empty.
 * 4. Suggestion sources are deduped by site target so the same page never appears twice.
 */
export const buildSpotlightActions = ({
  query,
  typedQuery,
  inlineCompletion,
  tabs,
  history,
  activeTabId,
  recentSearches = [],
  now = Date.now(),
}: SpotlightBuildInput): SpotlightBuildResult => {
  const normalizedQuery = query.trim()
  const parsed = parseEngineInput(query)
  const classification = classifyOmniboxInput(query)
  const effectiveQuery = parsed.isSiteSearch ? parsed.term : parsed.activationEngine ? '' : normalizedQuery
  const queryText = effectiveQuery.toLowerCase()
  const hasLocalQuery = queryText.length > 0
  const activeTab = tabs.find((tab) => tab.id === activeTabId)
  const items: SpotlightActionDescriptor[] = []
  const tabUrls = new Set<string>()

  const searchAction = (
    id: string,
    term: string,
    score: number,
    inNewTab: boolean,
    labelSuffix?: string
  ): SpotlightActionDescriptor => {
    const engine = classification.engine
    const url = engine.buildUrl(term)
    const isSite = parsed.isSiteSearch
    return {
      id,
      kind: inNewTab ? 'create' : 'search',
      label: `${isSite ? `Search ${engine.name} for` : 'Search for'} "${term}"${labelSuffix || ''}`,
      description: isSite
        ? `Search with ${engine.name}${inNewTab ? ' in a new tab' : ''}`
        : inNewTab
          ? 'Open search results in a fresh tab'
          : 'Navigate current tab to search results',
      badge: engine.name,
      score,
      command: inNewTab
        ? { type: 'openInNewTab', url, searchTerm: term }
        : { type: 'navigateCurrentTab', url, searchTerm: term },
    }
  }

  // Engine alias waiting for Space/Tab (`@yt`, `youtube`).
  if (parsed.activationAlias && parsed.activationEngine) {
    const engine = parsed.activationEngine
    items.push({
      id: `activate-engine:${engine.id}`,
      kind: 'search',
      label: `Search ${engine.name}`,
      description: `Press Space or Tab to search with ${engine.name}`,
      badge: engine.keyword,
      score: 1000,
      command: { type: 'activateEngine', keyword: engine.keyword },
    })
  }

  const exactActiveUrl =
    classification.kind === 'url' &&
    !!activeTab &&
    (isSameHref(activeTab.url, classification.url) || isSameTarget(activeTab.url, classification.url))

  // Re-entering the active tab URL reloads it, like an omnibox.
  if (exactActiveUrl && activeTab) {
    items.push({
      id: 'reload:active',
      kind: 'create',
      label: `Reload ${activeTab.title || activeTab.url}`,
      description: 'Reload the current page',
      score: 1000,
      command: { type: 'reload', tabId: activeTab.id },
    })
  }

  const fuseTabs = fuzzyMap(tabs, queryText)
  const rawTabs = tabs.map((tab, order) => ({ tab, order, fuzzy: fuseTabs.get(tab) }))

  let exactTabTarget = false
  for (const { tab, order, fuzzy } of rawTabs) {
    const isActive = tab.id === activeTabId
    const exactUrl = classification.kind === 'url' && isSameHref(tab.url, classification.url)
    const exactTarget = classification.kind === 'url' && isSameTarget(tab.url, classification.url)
    const exactTitle = hasLocalQuery && (tab.title || '').toLowerCase() === queryText
    if (isActive && (exactUrl || exactTarget)) continue
    if (exactUrl || exactTarget) exactTabTarget = true

    const titleQuality = matchQuality(tab.title || '', queryText)
    const urlQuality = matchQuality(tab.url || '', queryText)
    const quality = Math.max(titleQuality.score, urlQuality.score)

    let score: number
    if (exactUrl) score = 960
    else if (exactTarget) score = 940
    else if (exactTitle) score = 920
    else if (!hasLocalQuery) score = 600 - order * 10
    else if (quality >= 58) score = quality + 640 + Math.round((1 - (fuzzy ?? 0.5)) * 20)
    else if (fuzzy !== undefined) score = Math.max(480, 660 - Math.round(fuzzy * 180))
    else continue

    if (!hasLocalQuery && isActive) continue // Zen does not suggest switching to the current tab.

    items.push({
      id: `tab:${tab.id}`,
      kind: 'tab',
      label: tab.title || tab.url || 'New tab',
      description: tab.url || 'Switch to tab',
      badge: exactUrl || exactTarget || quality >= 85 ? 'Switch to tab' : undefined,
      score,
      command: { type: 'switchTab', tabId: tab.id },
    })
    tabUrls.add(normalizeForDedupe(tab.url))
  }

  // GET_HISTORY is newest-first, but sort defensively so the freshest 300 are always used.
  const recentHistory = [...history].sort((a, b) => b.timestamp - a.timestamp).slice(0, HISTORY_LIMIT)
  const fuseHistory = fuzzyMap(recentHistory, queryText)
  const historyCandidates = recentHistory
    .map((entry, index) => ({ entry, index, fuzzy: fuseHistory.get(entry) }))
    .filter(
      ({ entry, fuzzy }) =>
        !hasLocalQuery ||
        fuzzy !== undefined ||
        matchQuality(entry.title, queryText).tier > 0 ||
        matchQuality(entry.url, queryText).tier > 0
    )

  for (const { entry, index, fuzzy } of hasLocalQuery ? historyCandidates.slice(0, 5) : historyCandidates.slice(0, 8)) {
    if (tabUrls.has(normalizeForDedupe(entry.url))) continue
    if (inlineCompletion && isSameHref(entry.url, inlineCompletion.url)) continue
    const boost = recencyBoost(entry, now)
    const exactUrl = hasLocalQuery && classification.kind === 'url' && isSameHref(entry.url, classification.url)
    const exactTarget = hasLocalQuery && classification.kind === 'url' && isSameTarget(entry.url, classification.url)
    const quality = Math.max(matchQuality(entry.title, queryText).score, matchQuality(entry.url, queryText).score)

    let score: number
    if (!hasLocalQuery) score = 700 + boost - index
    else if (exactUrl) score = 820 + Math.round(boost * 0.2)
    else if (exactTarget) score = 780 + Math.round(boost * 0.2)
    else if (quality >= 58) score = quality + 600 + Math.round(boost * 0.3)
    else score = Math.max(400, 560 - Math.round((fuzzy ?? 0.5) * 180)) + Math.round(boost * 0.3)

    items.push({
      id: `history:${entry.id}:${index}`,
      kind: 'history',
      label: entry.title || entry.url,
      description: entry.url,
      score,
      command: { type: 'openInNewTab', url: entry.url },
    })
  }

  // Typed URL action: first row for URL-like input unless already open in a tab.
  if (classification.kind === 'url') {
    const isAutocompleted = !!inlineCompletion && isSameHref(classification.url, inlineCompletion.url)
    if (!exactActiveUrl && !exactTabTarget) {
      items.push({
        id: `goto:${classification.url}`,
        kind: 'create',
        label: `Go to "${normalizedQuery}"`,
        description: isAutocompleted
          ? `Autocomplete from ${inlineCompletion?.source === 'tab' ? 'open tab' : 'history'} — Tab to accept`
          : 'Navigate current tab',
        badge: isAutocompleted ? 'Tab' : 'URL',
        score: 880,
        command: { type: 'navigateCurrentTab', url: classification.url },
      })
    }
    items.push({
      id: `open-new-tab:${classification.url}`,
      kind: 'create',
      label: `Open "${normalizedQuery}" in a new tab`,
      description: 'Open the typed address in a fresh tab',
      score: exactTabTarget ? 420 : 840,
      command: { type: 'openInNewTab', url: classification.url },
    })
    // Explicit escape hatch to the exact text typed before inline completion.
    if (isAutocompleted && typedQuery) {
      const typedClassification = classifyOmniboxInput(typedQuery)
      if (typedClassification.kind === 'url' && !isSameHref(typedClassification.url, classification.url)) {
        items.push({
          id: `goto-typed:${typedClassification.url}`,
          kind: 'create',
          label: `Go to "${typedQuery.trim()}"`,
          description: 'Navigate to the typed address',
          badge: 'URL',
          score: 830,
          command: { type: 'navigateCurrentTab', url: typedClassification.url },
        })
      }
    }
  }

  // Site-search mode with no term yet: show a clear prompt instead of local-only results.
  if (parsed.isSiteSearch && !effectiveQuery) {
    const engine = parsed.engine
    items.push({
      id: `site-search-prompt:${engine.id}`,
      kind: 'search',
      label: `Search ${engine.name}…`,
      description: `Type a query to search with ${engine.name}`,
      badge: engine.keyword,
      score: 900,
      command: { type: 'noop' },
    })
  }

  // Default search action: first row for search-like input (Zen's "Enter alone searches").
  if (hasLocalQuery) {
    items.push(
      searchAction(`search:${effectiveQuery}`, effectiveQuery, classification.kind === 'search' ? 860 : 400, false)
    )
    if (classification.kind === 'search') {
      items.push(searchAction(`search-new-tab:${effectiveQuery}`, effectiveQuery, 440, true))
    }
  }

  // Recent searches appear when the bar is empty (Zen's "Show recent searches").
  if (!hasLocalQuery && recentSearches.length > 0) {
    for (const [index, term] of recentSearches.slice(0, 5).entries()) {
      if (!term) continue
      items.push(searchAction(`recent-search:${term}:${index}`, term, 680 - index * 10, false, ' (recent)'))
    }
  }

  items.push({
    id: 'create:new-tab',
    kind: 'create',
    label: 'Create new tab',
    description: hasLocalQuery ? 'Open a blank tab' : 'Open a fresh tab',
    score: 200,
    command: { type: 'createNewTab' },
  })

  return {
    actions: items.sort((a, b) => b.score - a.score),
    parsed,
    classification,
    effectiveQuery,
  }
}
