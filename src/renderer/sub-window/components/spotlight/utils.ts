interface NormalizeOptions {
  ignoreScheme?: boolean
  ignoreWww?: boolean
}

const DEFAULT_PORTS: Record<string, string> = { 'http:': '80', 'https:': '443' }

const normalizeHref = (value: string, options: NormalizeOptions = {}): string | null => {
  const trimmed = value.trim()
  if (!trimmed) return null
  const candidates = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? [trimmed] : [`https://${trimmed}`]
  for (const candidate of candidates) {
    try {
      const url = new URL(candidate)
      let host = url.hostname.toLowerCase()
      if (options.ignoreWww) host = host.replace(/^www\./, '')
      const port = url.port && url.port !== DEFAULT_PORTS[url.protocol] ? `:${url.port}` : ''
      const pathname = url.pathname && url.pathname !== '/' ? url.pathname : ''
      const search = url.search
      const hash = url.hash === '#' ? '' : url.hash
      const scheme = options.ignoreScheme ? '' : `${url.protocol}//`
      return `${scheme}${host}${port}${pathname}${search}${hash}`
    } catch (error) {
      /* ignore */
    }
  }
  return null
}

/** Exact identity: same scheme, host (case-insensitive), path, query and hash. */
export const isSameHref = (a: string, b: string): boolean => {
  const normalized = normalizeHref(a)
  const target = normalizeHref(b)
  return !!normalized && !!target && normalized === target
}

/** Site/target identity for omnibox suggestions: ignores http/https and leading `www.`. */
export const isSameTarget = (a: string, b: string): boolean => {
  const normalized = normalizeHref(a, { ignoreScheme: true, ignoreWww: true })
  const target = normalizeHref(b, { ignoreScheme: true, ignoreWww: true })
  return !!normalized && !!target && normalized === target
}

export const normalizeForDedupe = (url: string): string =>
  normalizeHref(url, { ignoreScheme: true, ignoreWww: true }) || url

export const navigateCurrentTab = (url: string, activeTabId: string | undefined, close: () => void) => {
  if (activeTabId) {
    window.api.EMIT('VIEW_CHANGE_URL', { id: activeTabId, url })
  } else {
    window.api.INVOKE<{ id: string }>('CREATE_TAB', { url })
  }
  close()
}

export const openInNewTab = (url: string, close: () => void) => {
  const params = url ? { url } : undefined
  Promise.resolve(window.api.INVOKE<{ id: string }>('CREATE_TAB', params)).finally(close)
}
