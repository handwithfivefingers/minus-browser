import { app, session } from 'electron'

let hasCustomUserAgent = false
const configuredSessions = new WeakSet<Electron.Session>()

function getChromeVersion(): string {
  return process.versions.chrome || '150.0.0.0'
}

function getChromiumMajor(): string {
  return getChromeVersion().split('.')[0] || '150'
}

function normalizeChromeVersion(ua: string): string {
  // Mirror Min (https://github.com/minbrowser/min/blob/master/main/UASwitcher.js):
  // replace full Chrome version (e.g. 150.0.7871.46) with major.0.0.0 (150.0.0.0) to avoid fingerprinting and Twitch version checks
  const chromeVersion = getChromeVersion()
  const normalized = chromeVersion
    .split('.')
    .map((v, idx) => (idx === 0 ? v : '0'))
    .join('.')
  if (ua.includes(chromeVersion)) {
    return ua.replace(chromeVersion, normalized)
  }
  return ua.replace(/Chrome\/\d+(?:\.\d+){1,3}/g, `Chrome/${normalized}`)
}

/** Removes Electron/app branding from a UA and normalizes the Chrome version. */
export function sanitizeUserAgent(ua: string): string {
  return normalizeChromeVersion(
    (ua || '')
      .replace(/\s*(?:MinusBrowser|minusbrowser|Electron)\/[\w.-]+/gi, '')
      .replace(/\s+/g, ' ')
      .trim()
  )
}

/** Reduced Client Hints brand list matching a stock Google Chrome build. */
export function getClientHintBrands(major = getChromiumMajor()): string {
  return `"Chromium";v="${major}", "Google Chrome";v="${major}", "Not_A Brand";v="24"`
}

/** Full-version Client Hints list matching a stock Google Chrome build. */
export function getClientHintFullVersionList(fullVersion = getChromeVersion()): string {
  return `"Chromium";v="${fullVersion}", "Google Chrome";v="${fullVersion}", "Not_A Brand";v="24.0.0.0"`
}

function getFirefoxUA(): string {
  const rootUAs: Record<string, string> = {
    mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:FXVERSION.0) Gecko/20100101 Firefox/FXVERSION.0',
    windows: 'Mozilla/5.0 (Windows NT 10.0; WOW64; rv:FXVERSION.0) Gecko/20100101 Firefox/FXVERSION.0',
    linux: 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:FXVERSION.0) Gecko/20100101 Firefox/FXVERSION.0',
  }

  let rootUA: string
  if (process.platform === 'win32') {
    rootUA = rootUAs.windows
  } else if (process.platform === 'darwin') {
    rootUA = rootUAs.mac
  } else {
    rootUA = rootUAs.linux
  }

  const fxVersion = 91 + Math.floor((Date.now() - 1628553600000) / (4.1 * 7 * 24 * 60 * 60 * 1000))

  return rootUA.replace(/FXVERSION/g, String(fxVersion))
}

function findHeaderKey(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase()
  return Object.keys(headers).find((key) => key.toLowerCase() === lower)
}

function setHeader(headers: Record<string, string>, name: string, value: string): void {
  // Chromium can hand us headers with arbitrary casing (e.g. `sec-ch-ua`).
  // Remove every casing variant first, otherwise the request may carry a
  // duplicate Electron-branded header alongside our clean one.
  const lower = name.toLowerCase()
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key]
  }
  headers[name] = value
}

function deleteHeader(headers: Record<string, string>, name: string): void {
  const key = findHeaderKey(headers, name)
  if (key) delete headers[key]
}

function applyClientHints(headers: Record<string, string>): void {
  // Mirror Min's UASwitcher but use stock Chrome 3-brand format
  // (Chromium + Google Chrome + Not_A Brand). Cloudflare/protected sites
  // compare Sec-CH-UA against navigator.userAgentData and the UA string.
  const chromiumMajor = getChromiumMajor()
  const fullVersion = getChromeVersion()
  setHeader(headers, 'Sec-CH-UA', getClientHintBrands(chromiumMajor))
  setHeader(headers, 'Sec-CH-UA-Mobile', '?0')
  const platformMap: Record<string, string> = { darwin: '"macOS"', win32: '"Windows"', linux: '"Linux"' }
  setHeader(headers, 'Sec-CH-UA-Platform', platformMap[process.platform] || '"Linux"')

  // Full-version hints are only sent when requested via Accept-CH. Rewrite
  // them if present so they never leak `Electron` / `MinusBrowser`.
  if (findHeaderKey(headers, 'sec-ch-ua-full-version-list')) {
    setHeader(headers, 'Sec-CH-UA-Full-Version-List', getClientHintFullVersionList(fullVersion))
  }
  if (findHeaderKey(headers, 'sec-ch-ua-full-version')) {
    setHeader(headers, 'Sec-CH-UA-Full-Version', fullVersion)
  }

  // Remove or clean any remaining hint headers that still carry Electron or
  // app branding (arch, bitness, platform-version, model, wow64, ...).
  for (const key of Object.keys(headers)) {
    const lower = key.toLowerCase()
    if (!lower.startsWith('sec-ch-ua-')) continue
    if (lower === 'sec-ch-ua-mobile' || lower === 'sec-ch-ua-platform') continue
    if (lower === 'sec-ch-ua-full-version' || lower === 'sec-ch-ua-full-version-list') continue
    const value = headers[key]
    if (value && (value.includes('Electron') || value.includes('MinusBrowser'))) {
      deleteHeader(headers, key)
    }
  }
}

function enableGoogleUASwitcher(ses: Electron.Session): void {
  if (configuredSessions.has(ses)) return
  configuredSessions.add(ses)
  ses.webRequest.onBeforeSendHeaders((details, callback) => {
    if (!hasCustomUserAgent && details.url.includes('accounts.google.com')) {
      try {
        const urlObj = new URL(details.url)
        if (urlObj.hostname === 'accounts.google.com') {
          details.requestHeaders['User-Agent'] = getFirefoxUA()
        }
      } catch {
        // ignore malformed URL
      }
    }

    if (!hasCustomUserAgent) {
      const headers = details.requestHeaders as Record<string, string>
      applyClientHints(headers)
      // Defense-in-depth: ensure the User-Agent header never carries
      // Electron/app tokens or the full Chrome version.
      const uaKey = findHeaderKey(headers, 'user-agent') || 'User-Agent'
      const ua = headers[uaKey] as string | undefined
      if (ua && (ua.includes('Electron') || /minusbrowser/i.test(ua) || ua.includes(getChromeVersion()))) {
        headers[uaKey] = sanitizeUserAgent(ua)
      }
    }

    callback({ cancel: false, requestHeaders: details.requestHeaders })
  })
}

export function setupUserAgent(ses: Electron.Session): void {
  enableGoogleUASwitcher(ses)
}

export function initializeUserAgent(): void {
  const defaultUserAgent = app.userAgentFallback || ''
  let newUserAgent: string

  if (process.env.MINUS_CUSTOM_USER_AGENT) {
    newUserAgent = process.env.MINUS_CUSTOM_USER_AGENT
    hasCustomUserAgent = true
  } else {
    newUserAgent = sanitizeUserAgent(defaultUserAgent)
  }

  app.userAgentFallback = newUserAgent

  app.once('ready', () => {
    enableGoogleUASwitcher(session.defaultSession)
  })

  app.on('session-created', enableGoogleUASwitcher)
}
