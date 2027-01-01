export interface SearchEngine {
  id: string
  name: string
  /** Keyword used in the URL bar (Zen-style `@keyword`). */
  keyword: string
  /** Aliases accepted before pressing Space or Tab to enter site-search mode. */
  aliases: string[]
  buildUrl: (query: string) => string
}

const googleUrl = (query: string) => `https://www.google.com/search?q=${encodeURIComponent(query)}`

export const DEFAULT_SEARCH_ENGINE: SearchEngine = {
  id: 'google',
  name: 'Google',
  keyword: '@google',
  aliases: ['@g', '@google'],
  buildUrl: googleUrl,
}

/** Built-in site-search shortcuts, mirroring Zen's "site search" flow. */
export const SITE_SEARCH_ENGINES: SearchEngine[] = [
  {
    id: 'youtube',
    name: 'YouTube',
    keyword: '@youtube',
    aliases: ['@yt', '@youtube', 'youtube'],
    buildUrl: (q) => `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
  },
  {
    id: 'github',
    name: 'GitHub',
    keyword: '@github',
    aliases: ['@gh', '@github', 'github'],
    buildUrl: (q) => `https://github.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'wikipedia',
    name: 'Wikipedia',
    keyword: '@wikipedia',
    aliases: ['@wiki', '@wikipedia', 'wikipedia'],
    buildUrl: (q) => `https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}`,
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    keyword: '@duckduckgo',
    aliases: ['@ddg', '@duckduckgo', 'duckduckgo'],
    buildUrl: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'reddit',
    name: 'Reddit',
    keyword: '@reddit',
    aliases: ['@reddit', 'reddit'],
    buildUrl: (q) => `https://www.reddit.com/search/?q=${encodeURIComponent(q)}`,
  },
]

const allEngines = [DEFAULT_SEARCH_ENGINE, ...SITE_SEARCH_ENGINES]

export const findSiteEngineByAlias = (token: string): SearchEngine | undefined =>
  SITE_SEARCH_ENGINES.find((engine) => engine.aliases.includes(token.toLowerCase()))

export interface ParsedEngineInput {
  /** Active engine: a site engine when the prefix is present, otherwise default Google. */
  engine: SearchEngine
  /** The search term after an active prefix (or the whole query when no prefix). */
  term: string
  /** True once a prefix has been committed with Space/Tab. */
  isSiteSearch: boolean
  /** Exact site-search alias typed with no trailing space yet (Space/Tab activates it). */
  activationAlias: string | null
  /** Engine that will be activated by Space/Tab on `activationAlias`. */
  activationEngine: SearchEngine | null
}

/**
 * Zen-style engine parsing: `@yt ` or `youtube ` enters YouTube search mode;
 * typing the bare alias (`@yt`, `youtube`) offers Space/Tab to activate it.
 */
export const parseEngineInput = (input: string): ParsedEngineInput => {
  const trimmed = input.trim()
  const lower = trimmed.toLowerCase()

  if (!trimmed) {
    return {
      engine: DEFAULT_SEARCH_ENGINE,
      term: '',
      isSiteSearch: false,
      activationAlias: null,
      activationEngine: null,
    }
  }

  // Committed `@keyword <term>` prefix (trailing whitespace activates an empty-term search).
  const atMatch = input.match(/^(@[a-z0-9_-]+)\s+(.*)$/i)
  if (atMatch) {
    const engine = allEngines.find((e) => e.aliases.includes(atMatch[1].toLowerCase()))
    if (engine) {
      return {
        engine,
        term: atMatch[2].trim(),
        isSiteSearch: true,
        activationAlias: null,
        activationEngine: null,
      }
    }
  }

  // Committed plain site-name prefix (`youtube <term>`), Zen's site search.
  const plainMatch = input.match(/^([a-z0-9_-]+)\s+(.*)$/i)
  if (plainMatch) {
    const engine = findSiteEngineByAlias(plainMatch[1])
    if (engine) {
      return {
        engine,
        term: plainMatch[2].trim(),
        isSiteSearch: true,
        activationAlias: null,
        activationEngine: null,
      }
    }
  }

  // Bare alias: no space yet, so it is still a normal query until Space/Tab.
  const activationEngine = findSiteEngineByAlias(lower) || null
  return {
    engine: DEFAULT_SEARCH_ENGINE,
    term: trimmed,
    isSiteSearch: false,
    activationAlias: activationEngine ? trimmed : null,
    activationEngine,
  }
}

export type OmniboxClassification =
  | { kind: 'empty'; url: undefined; engine: SearchEngine }
  | { kind: 'url'; url: string; engine: SearchEngine }
  | { kind: 'search'; url: string; engine: SearchEngine }

const IPV4 = /^(?:25[0-5]|2[0-4]\d|[01]?\d\d?)(?:\.(?:25[0-5]|2[0-4]\d|[01]?\d\d?)){3}$/
const IPV6 =
  /^(?:[0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}$|^::1$|^::$|^(?:[0-9a-fA-F]{1,4}:){1,7}:$|^(?:[0-9a-fA-F]{1,4}:){1,6}:[0-9a-fA-F]{1,4}$|^(?:[0-9a-fA-F]{1,4}:){1,5}(?::[0-9a-fA-F]{1,4}){1,2}$|^(?:[0-9a-fA-F]{1,4}:){1,4}(?::[0-9a-fA-F]{1,4}){1,3}$|^(?:[0-9a-fA-F]{1,4}:){1,3}(?::[0-9a-fA-F]{1,4}){1,4}$|^(?:[0-9a-fA-F]{1,4}:){1,2}(?::[0-9a-fA-F]{1,4}){1,5}$|^[0-9a-fA-F]{1,4}:(?::[0-9a-fA-F]{1,4}){1,6}$|^:(?::[0-9a-fA-F]{1,4}){1,7}$/

const LABEL = /^[\p{L}\p{N}](?:[\p{L}\p{N}-]{0,61}[\p{L}\p{N}])?$/u
const TLD = /^(?:[\p{L}]{2,}|xn--[\p{L}\p{N}-]{2,})$/u

const isDomain = (host: string): boolean => {
  const labels = host.split('.')
  if (labels.length < 2) return false
  if (!labels.every((label) => LABEL.test(label))) return false
  return TLD.test(labels[labels.length - 1])
}

/**
 * Single source of truth for "URL or search?", used by both action generation
 * and Enter handling so the label always matches the destination.
 */
export const classifyOmniboxInput = (input: string): OmniboxClassification => {
  const parsed = parseEngineInput(input)
  const query = input.trim()
  const engine = parsed.engine

  if (parsed.isSiteSearch) {
    return parsed.term
      ? { kind: 'search', url: engine.buildUrl(parsed.term), engine }
      : { kind: 'empty', url: undefined, engine }
  }
  if (parsed.activationEngine) {
    // Bare alias means "press Space/Tab to search this site", not a Google search.
    return { kind: 'empty', url: undefined, engine: parsed.activationEngine }
  }

  if (!query) return { kind: 'empty', url: undefined, engine }

  // Explicit scheme.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(query)) {
    return { kind: 'url', url: query, engine }
  }

  // Strip path/query/hash and optional numeric port from the authority.
  const authority = query.split(/[/?#]/)[0]
  const bracketMatch = authority.match(/^(\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?$/)
  const portMatch = !bracketMatch ? authority.match(/^([^:]+):(\d{1,5})$/) : null
  const host = bracketMatch ? bracketMatch[1] : portMatch ? portMatch[1] : authority
  const port = bracketMatch ? bracketMatch[2] : portMatch ? portMatch[2] : undefined
  if (port !== undefined && (port < 1 || port > 65535)) {
    return { kind: 'search', url: engine.buildUrl(query), engine }
  }

  if (/^localhost$/i.test(host) && !query.includes(' ')) {
    return { kind: 'url', url: `http://${query}`, engine }
  }
  if (IPV4.test(host)) {
    return { kind: 'url', url: `http://${query}`, engine }
  }
  if (bracketMatch && IPV6.test(host.slice(1, -1))) {
    return { kind: 'url', url: `http://${query}`, engine }
  }
  if (IPV6.test(host)) {
    const suffix = query.slice(host.length)
    return { kind: 'url', url: `http://[${host}]${suffix}`, engine }
  }

  if (!/\s/.test(query) && !query.includes('@') && !host.includes(':') && isDomain(host)) {
    return { kind: 'url', url: `https://${query}`, engine }
  }

  return { kind: 'search', url: engine.buildUrl(query), engine }
}
