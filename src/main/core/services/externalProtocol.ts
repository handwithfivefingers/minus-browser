import { shell } from 'electron'

import log from 'electron-log'

import { isExternalProtocolUrl } from '~/shared/utils/externalProtocol'

export { isExternalProtocolUrl } from '~/shared/utils/externalProtocol'

const DEDUPE_MS = 1500
const recentOpens = new Map<string, number>()

/**
 * Hands any external protocol URL (e.g. `myapp://...`, `com.vendor.app://...`,
 * `mailto:`) to the OS so the dynamically registered third-party application
 * is triggered.
 */
export function openExternalProtocol(rawUrl: string): boolean {
  if (!isExternalProtocolUrl(rawUrl)) return false
  const url = rawUrl.trim()
  const now = Date.now()
  for (const [entry, timestamp] of recentOpens) {
    if (now - timestamp > DEDUPE_MS) recentOpens.delete(entry)
  }
  const last = recentOpens.get(url)
  if (last && now - last < DEDUPE_MS) return true
  recentOpens.set(url, now)
  log.info(`[ExternalProtocol] opening ${url.split('?')[0]}`)
  void shell.openExternal(url).catch((error) => {
    log.error('Failed to open external protocol:', url.split('?')[0], error)
  })
  return true
}

/**
 * Installs navigation interception for external protocols on a webContents.
 * Used for tabs, OAuth popups and any other page so redirecting to any custom
 * scheme (e.g. `myapp://callback`, `com.vendor.app://auth`) launches the
 * OS-registered third-party app instead of ending on an
 * ERR_UNKNOWN_URL_SCHEME error page.
 */
export function installExternalProtocolHandlers(wc: Electron.WebContents): void {
  if (!wc) return

  const handleNavigation = (event: any, url?: string) => {
    const targetUrl = url || event?.url
    if (!targetUrl || !isExternalProtocolUrl(targetUrl)) return
    event?.preventDefault?.()
    openExternalProtocol(targetUrl)
  }

  wc.on('will-navigate', (event, url) => handleNavigation(event, url))
  wc.on('will-redirect', (event, url) => handleNavigation(event, url))
  // Electron 30+: event itself carries `url` (single details argument).
  try {
    ;(wc as any).on('will-frame-navigate', (event: any) => {
      handleNavigation(event, event?.url)
    })
  } catch {
    // Older Electron versions do not expose will-frame-navigate.
  }

  // Fallback when Chromium has already decided to fail the navigation.
  wc.on('did-fail-load', (_event, errorCode, _errorDescription, validatedURL) => {
    if (errorCode === -302 && validatedURL && isExternalProtocolUrl(validatedURL)) {
      openExternalProtocol(validatedURL)
    }
  })

  try {
    wc.setWindowOpenHandler(({ url }) => {
      if (isExternalProtocolUrl(url)) {
        openExternalProtocol(url)
        return { action: 'deny' }
      }
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: { session: wc.session },
        },
      }
    })
  } catch {
    // webContents may already be destroyed.
  }
}
