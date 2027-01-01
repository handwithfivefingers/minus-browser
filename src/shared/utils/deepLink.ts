function stripQuotes(value: string): string {
  const trimmed = value.trim()
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

/** Normalizes a URL passed by the OS / another app on startup or second-instance. */
export function parseLaunchUrl(raw: string): string | null {
  if (typeof raw !== 'string') return null
  const candidate = stripQuotes(raw)
  if (!candidate || candidate.startsWith('-')) return null
  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (!parsed.hostname) return null
    return candidate
  } catch {
    return null
  }
}

/**
 * Extracts browser URLs from an Electron argv/commandLine array.
 *
 * On Windows, links from other applications arrive both on first launch and
 * in `second-instance` as extra argv entries (e.g. `MinusBrowser.exe "https://..."`).
 * Chromium/Electron may also append switches such as `--allow-file-access-from-files`,
 * so we never assume the URL is simply the last argument.
 */
export function extractLaunchUrls(args: readonly string[]): string[] {
  const urls: string[] = []
  const seen = new Set<string>()
  for (const arg of args || []) {
    const url = parseLaunchUrl(arg)
    if (!url || seen.has(url)) continue
    seen.add(url)
    urls.push(url)
  }
  return urls
}
