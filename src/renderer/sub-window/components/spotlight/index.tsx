import { useCallback, useEffect, useRef, useState } from 'react'

import { Tab } from '~/renderer/main-window/src/interfaces'
import { consumePayload } from '~/renderer/sub-window/payload-store'
import { IPC_EMIT_CHANNEL } from '~/shared/constants/ipc'
import { SUB_WINDOW_EMIT } from '~/shared/constants/ipc/sub-window'

import { IHistoryEntry, SpotlightAction, SpotlightProps } from '../../types/spotlight'

import { SpotlightFooter } from './SpotlightFooter'
import { SpotlightHeader } from './SpotlightHeader'
import { SpotlightResults } from './SpotlightResults'
import { SpotlightSearchInput } from './SpotlightSearchInput'
import { SpotlightCommand, buildSpotlightActions } from './actions'
import { findInlineCompletion } from './autocomplete'
import { navigateCurrentTab, openInNewTab } from './utils'

/** Zen-style persistent URL bar input: kept until a suggestion is chosen or the page navigates. */
let rememberedQuery = ''
let recentSearches: string[] = []

const recordRecentSearch = (term: string) => {
  const trimmed = term.trim()
  if (!trimmed) return
  recentSearches = [trimmed, ...recentSearches.filter((item) => item !== trimmed)].slice(0, 8)
}

export const SpotlightComponent = () => {
  const [query, setQuery] = useState('')
  const [tabs, setTabs] = useState<Tab[]>([])
  const [history, setHistory] = useState<IHistoryEntry[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [visible, setVisible] = useState(false)
  const [activeTabId, setActiveTabId] = useState<string | undefined>()
  const [suppressAutocompleteFor, setSuppressAutocompleteFor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const keyboardNavRef = useRef(false)

  const fetchTabs = useCallback(async () => {
    try {
      const result = await window.api.INVOKE<Tab[]>('GET_TABS')
      setTabs(result || [])
    } catch {
      /* ignore */
    }
  }, [])

  const fetchHistory = useCallback(async () => {
    try {
      const result = await window.api.INVOKE<IHistoryEntry[]>('GET_HISTORY')
      setHistory(result || [])
    } catch {
      /* ignore */
    }
  }, [])

  const closeSpotlight = useCallback(
    (clearInput = false) => {
      rememberedQuery = clearInput ? '' : query
      setVisible(false)
      window.api.EMIT(IPC_EMIT_CHANNEL.SPOTLIGHT_CLOSE)
    },
    [query]
  )

  const activateEngine = useCallback((keyword: string) => {
    setQuery(`${keyword} `)
    setActiveIndex(0)
    keyboardNavRef.current = false
  }, [])

  useEffect(() => {
    const payload = consumePayload<SpotlightProps>()
    // `location` mode prefills the current URL; `search` mode (Ctrl+K) restores remembered text.
    const nextQuery = payload
      ? payload.mode === 'location'
        ? payload.query || ''
        : payload.query || rememberedQuery
      : rememberedQuery
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuery(nextQuery)
    if (payload) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveTabId(payload?.activeTabId)
    }

    setVisible(true)
    Promise.all([fetchTabs(), fetchHistory()]).finally(() => setLoading(false))

    inputRef.current?.focus()
    inputRef.current?.select()

    window.api.LISTENER('GET_TABS', (payload?: Tab[]) => {
      setTabs(payload || [])
    })

    window.api.LISTENER('GET_HISTORY', (payload?: IHistoryEntry[]) => {
      setHistory(payload || [])
    })

    window.api.LISTENER(SUB_WINDOW_EMIT.PAYLOAD, (payload: any) => {
      if (payload) {
        setQuery(payload.mode === 'location' ? payload.query || '' : payload.query || rememberedQuery)
        setActiveTabId(payload?.activeTabId)
      }
    })
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeSpotlight()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [closeSpotlight])

  useEffect(() => {
    if (!visible) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [visible])

  useEffect(() => {
    if (suppressAutocompleteFor && inputRef.current) {
      inputRef.current.setSelectionRange(suppressAutocompleteFor.length, suppressAutocompleteFor.length)
    }
  }, [suppressAutocompleteFor])

  const inlineCompletion = findInlineCompletion({
    query,
    tabs,
    history,
    activeTabId,
    suppressFor: suppressAutocompleteFor,
  })
  const displayQuery = inlineCompletion ? inlineCompletion.text : query
  const normalizedQuery = displayQuery.trim()
  const completionStart = inlineCompletion ? displayQuery.length - inlineCompletion.suffix.length : undefined

  const {
    actions: descriptors,
    parsed,
    effectiveQuery,
  } = buildSpotlightActions({
    query: displayQuery,
    typedQuery: query,
    inlineCompletion,
    tabs,
    history,
    activeTabId,
    recentSearches,
  })

  const runCommand = (command: SpotlightCommand) => {
    switch (command.type) {
      case 'reload':
        window.api.EMIT('ON_RELOAD', { id: command.tabId })
        closeSpotlight(true)
        break
      case 'switchTab':
        window.api.EMIT('OPEN_TAB_BY_ID', { id: command.tabId })
        closeSpotlight(true)
        break
      case 'activateEngine':
        activateEngine(command.keyword)
        break
      case 'navigateCurrentTab':
        if (command.searchTerm) recordRecentSearch(command.searchTerm)
        navigateCurrentTab(command.url, activeTabId, () => closeSpotlight(true))
        break
      case 'openInNewTab':
        if (command.searchTerm) recordRecentSearch(command.searchTerm)
        openInNewTab(command.url, () => closeSpotlight(true))
        break
      case 'createNewTab':
        openInNewTab('', () => closeSpotlight(true))
        break
      case 'noop':
        break
    }
  }

  const actions: SpotlightAction[] = descriptors.map((descriptor) => ({
    id: descriptor.id,
    kind: descriptor.kind,
    label: descriptor.label,
    description: descriptor.description,
    badge: descriptor.badge,
    score: descriptor.score,
    onSelect: () => runCommand(descriptor.command),
  }))

  useEffect(() => {
    if (activeIndex >= actions.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setActiveIndex(Math.max(actions.length - 1, 0))
    }
  }, [actions.length, activeIndex])

  useEffect(() => {
    if (listRef.current && actions[activeIndex]) {
      const item = listRef.current.children[activeIndex] as HTMLElement | undefined
      item?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [activeIndex, actions.length])

  const onSubmit = () => {
    const action = actions[activeIndex] || actions[0]
    if (action) action.onSelect()
    else closeSpotlight()
  }

  const moveSelection = (delta: number) => {
    if (actions.length === 0) return
    keyboardNavRef.current = true
    setActiveIndex((current) => (current + delta + actions.length) % actions.length)
  }

  if (!visible) return null

  return (
    <div
      className="animate-fade-in fixed inset-0 z-999 flex items-start justify-center pt-16 md:pt-24"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) closeSpotlight()
      }}
      aria-hidden
    >
      <div
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-md dark:bg-slate-950/60"
        onClick={() => closeSpotlight()}
        aria-hidden
      />

      <div className="animate-slide-down relative mx-4 w-full max-w-2xl">
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.06),0_40px_80px_rgba(0,0,0,0.1)] backdrop-blur-xl dark:border-white/8 dark:bg-slate-950/95 dark:shadow-[0_0_0_1px_rgba(255,255,255,0.05),0_40px_80px_rgba(0,0,0,0.6)]">
          <SpotlightHeader tabCount={tabs.length} onClose={() => closeSpotlight()} />

          <SpotlightSearchInput
            value={displayQuery}
            inputRef={inputRef}
            hasActions={actions.length > 0}
            engineName={parsed.isSiteSearch || parsed.activationEngine ? parsed.engine.name : undefined}
            activationEngineName={parsed.activationEngine?.name}
            effectiveQuery={effectiveQuery}
            completionStart={completionStart}
            onChange={(value) => {
              setQuery(value)
              setSuppressAutocompleteFor(null)
              setActiveIndex(0)
              keyboardNavRef.current = false
            }}
            onArrowDown={() => moveSelection(1)}
            onArrowUp={() => moveSelection(-1)}
            onTab={() => {
              if (inlineCompletion) {
                setQuery(inlineCompletion.text)
                setSuppressAutocompleteFor(inlineCompletion.text)
                setActiveIndex(0)
                return
              }
              if (parsed.activationAlias) {
                activateEngine(parsed.activationAlias)
                return
              }
              moveSelection(1)
            }}
            onShiftTab={() => moveSelection(-1)}
            onSpace={() => {
              if (parsed.activationAlias) activateEngine(parsed.activationAlias)
            }}
            onDismissCompletion={() => setSuppressAutocompleteFor(query.trim())}
            onSubmit={onSubmit}
            onClose={() => closeSpotlight()}
          />

          <SpotlightResults
            actions={actions}
            activeIndex={activeIndex}
            loading={loading}
            normalizedQuery={normalizedQuery}
            listRef={listRef}
            onSelect={(index) => {
              if (!keyboardNavRef.current) setActiveIndex(index)
            }}
            onPointerMove={() => {
              keyboardNavRef.current = false
            }}
          />

          {actions.length > 0 && <SpotlightFooter activeIndex={activeIndex} actionsLength={actions.length} />}
        </div>
      </div>
    </div>
  )
}
