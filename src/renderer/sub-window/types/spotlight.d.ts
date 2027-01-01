export interface IHistoryEntry {
  id: string
  url: string
  title: string
  favicon: string
  timestamp: number
  visitCount: number
}

export interface SpotlightProps {
  query: string
  activeTabId?: string
  /** `search` = Ctrl+K search mode; `location` = address-bar / Ctrl+L URL mode. */
  mode?: 'search' | 'location'
}

interface SpotlightActionBase {
  id: string
  label: string
  description: string
  badge?: string
  onSelect: () => void
  score: number
}

export type SpotlightAction =
  | (SpotlightActionBase & { kind: 'tab' })
  | (SpotlightActionBase & { kind: 'history' })
  | (SpotlightActionBase & { kind: 'search' })
  | (SpotlightActionBase & { kind: 'create' })
