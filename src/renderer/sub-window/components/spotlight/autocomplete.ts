import { Tab } from '~/renderer/main-window/src/interfaces'

import { IHistoryEntry } from '../../types/spotlight'

import { recencyBoost } from './actions'
import { classifyOmniboxInput } from './search-engine'

export interface InlineCompletion {
  /** Full text displayed in the input, e.g. `xyz.com/1`. */
  text: string
  /** The suffix selected for replacement, e.g. `/1`. */
  suffix: string
  /** Canonical destination of the completion, e.g. `https://xyz.com/1`. */
  url: string
  source: 'history' | 'tab'
}

const stripScheme = (value: string) => value.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return null
  }
}

interface Candidate {
  url: string
  source: 'history' | 'tab'
  boost: number
  timestamp: number
}

/**
 * Browser-style inline autocomplete for URL-like input:
 * typing `xyz.com` when history has `xyz.com/1` shows `xyz.com/1` with `/1`
 * selected. `Tab` accepts it, `Delete` dismisses it, `Enter` uses the displayed URL.
 */
export const findInlineCompletion = ({
  query,
  history,
  tabs,
  activeTabId,
  now = Date.now(),
  suppressFor,
}: {
  query: string
  history: IHistoryEntry[]
  tabs: Tab[]
  activeTabId?: string
  now?: number
  suppressFor?: string | null
}): InlineCompletion | null => {
  const typed = query.trim()
  if (!typed || /\s/.test(typed) || typed === suppressFor) return null

  const classification = classifyOmniboxInput(typed)
  if (classification.kind !== 'url' || !classification.url) return null

  const typedHost = hostOf(classification.url)
  if (!typedHost) return null
  const typedNorm = stripScheme(typed)
  const typedNormLower = typedNorm.toLowerCase()

  const recentHistory = [...history].sort((a, b) => b.timestamp - a.timestamp).slice(0, 300)
  const candidates: Candidate[] = [
    ...recentHistory.map((entry) => ({
      url: entry.url,
      source: 'history' as const,
      boost: recencyBoost(entry, now),
      timestamp: entry.timestamp,
    })),
    ...tabs
      .filter((tab) => tab.id !== activeTabId)
      .map((tab) => ({
        url: tab.url,
        source: 'tab' as const,
        boost: 40,
        timestamp: now,
      })),
  ]

  let best: { completion: InlineCompletion; rank: number } | null = null
  for (const candidate of candidates) {
    if (!candidate.url || hostOf(candidate.url) !== typedHost) continue
    const candidateNorm = stripScheme(candidate.url)
    const candidateLower = candidateNorm.toLowerCase()
    if (!candidateLower.startsWith(typedNormLower) || candidateNorm.length <= typedNorm.length) continue

    const suffix = candidateNorm.slice(typedNorm.length)
    const completion: InlineCompletion = {
      text: typed + suffix,
      suffix,
      url: candidate.url,
      source: candidate.source,
    }
    // Frecency first, then shorter completion (prefer `xyz.com/1` over `xyz.com/1/details`).
    const rank = candidate.boost * 1000 - suffix.length
    if (!best || rank > best.rank) best = { completion, rank }
  }

  return best?.completion || null
}
