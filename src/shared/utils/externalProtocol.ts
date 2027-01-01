const BLOCKED_PROTOCOLS = new Set([
  // Schemes handled inside the browser (or dangerous pseudo-schemes) must
  // never be forwarded to the OS.
  'about:',
  'blob:',
  'chrome:',
  'chrome-extension:',
  'data:',
  'devtools:',
  'file:',
  'filesystem:',
  'javascript:',
  'view-source:',
  'vbscript:',
])

/**
 * Returns true when a URL uses an external protocol (for example
 * `anc://callback?code=...`, `mailto:`, `tel:`) that has to be handed off to
 * the operating system via `shell.openExternal`.
 */
export function isExternalProtocolUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false
  const trimmed = rawUrl.trim()
  if (!trimmed) return false
  try {
    const parsed = new URL(trimmed)
    const protocol = parsed.protocol.toLowerCase()
    if (!protocol || protocol === 'http:' || protocol === 'https:') return false
    if (BLOCKED_PROTOCOLS.has(protocol)) return false
    // Require a valid scheme with at least one character after the colon.
    return /^[a-z][a-z0-9+.-]*:$/i.test(protocol)
  } catch {
    return false
  }
}
