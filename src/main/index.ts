import { app, BrowserWindow, Menu, Notification, systemPreferences } from 'electron'
import path from 'node:path'

import log from 'electron-log'
import started from 'electron-squirrel-startup'

import { findbarService } from '../features/findbar/service'
import { extractLaunchUrls } from '../shared/utils/deepLink'

import { CommandController } from './core/controller/commandController'
import { ViewController } from './core/controller/viewController'
import { installExternalProtocolHandlers } from './core/services/externalProtocol'
import { menuApplication } from './core/services/menu'
import { browserSession, sessionInitPromise } from './core/services/session'
import {
  migrateWindowsBrowserRegistry,
  registerAsWindowsBrowser,
  unregisterAsWindowsBrowser,
} from './core/services/windowsBrowser'
import { createMainWindow, loadAppURL, setupLogging, setupWindowCrashHandlers } from './core/window'
import { initializeUserAgent, setupUserAgent } from './core/window/userAgent'

app.commandLine.appendSwitch('disable-blink-features', 'AutomationControlled')
// Mirror Min: prevent throttling of hidden views (Twitch background playback) — https://github.com/electron/electron/issues/17942
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows', 'true')

Object.assign(console, log.functions)

initializeUserAgent()

if (process.argv.includes('--squirrel-install')) {
  registerAsWindowsBrowser()
} else if (process.argv.includes('--squirrel-uninstall')) {
  unregisterAsWindowsBrowser()
}
if (started) app.quit()

if (process.platform === 'win32') {
  migrateWindowsBrowserRegistry()
}

Menu.setApplicationMenu(null)

// Tabs, OAuth popups and any other webContents in the app: hand custom
// protocol navigations (any OS-registered scheme, dynamically) to the OS so
// the third-party application is triggered instead of failing with
// ERR_UNKNOWN_URL_SCHEME.
app.on('web-contents-created', (_event, contents) => {
  installExternalProtocolHandlers(contents)
})

if (process.env.NODE_ENV !== 'development') {
  if (process.defaultApp) {
    if (process.argv.length >= 2) {
      app.setAsDefaultProtocolClient('http', process.execPath, [path.resolve(process.argv[1])])
      app.setAsDefaultProtocolClient('https', process.execPath, [path.resolve(process.argv[1])])
    }
  } else {
    app.setAsDefaultProtocolClient('http')
    app.setAsDefaultProtocolClient('https')
  }
}

let browser: BrowserWindow | null = null
let viewController: ViewController | null = null
let didRunBeforeQuit = false
let persistPromise: Promise<void> | null = null

// Links handed to MinusBrowser by the OS / other apps. They are queued until
// the window, TabController and renderer are all ready, otherwise a startup
// URL would race TabController.initialize() and be dropped (Windows launch).
const pendingDeepLinkUrls: string[] = []
let appWindowReadyResolve: (() => void) | null = null
const appWindowReadyPromise = new Promise<void>((resolve) => {
  appWindowReadyResolve = resolve
})
let deepLinkDrainInFlight: Promise<void> | null = null

function queueDeepLinkUrls(urls: string[]) {
  if (!urls.length) return
  log.info(`[DeepLink] queued ${urls.length} URL(s): ${urls.map((u) => u.split('?')[0]).join(', ')}`)
  pendingDeepLinkUrls.push(...urls)
  void drainDeepLinkUrls()
}

function drainDeepLinkUrls(): Promise<void> {
  if (deepLinkDrainInFlight) return deepLinkDrainInFlight
  deepLinkDrainInFlight = (async () => {
    try {
      await appWindowReadyPromise
      while (pendingDeepLinkUrls.length > 0) {
        const url = pendingDeepLinkUrls.shift()!
        if (!viewController) continue
        try {
          await viewController.openUrlInNewTab(url)
        } catch (error) {
          log.error('Failed to open deep link:', url, error)
        }
      }
    } finally {
      deepLinkDrainInFlight = null
    }
  })()
  return deepLinkDrainInFlight
}
if (process.env.NODE_ENV !== 'development') {
  const gotTheLock = app.requestSingleInstanceLock()
  if (!gotTheLock) {
    app.quit()
  }
}

async function flushPersistenceOnQuit() {
  if (!persistPromise) {
    persistPromise = (async () => {
      try {
        await viewController?.persist()
      } catch (error) {
        log.error('flushPersistenceOnQuit failed', error)
      }
    })()
  }
  await persistPromise
}

async function createWindow() {
  try {
    if (browser) return
    const win = await createMainWindow({ session: browserSession })
    setupUserAgent(browserSession)
    browser = win

    // Critical path: show window as soon as possible — don't block on
    // tabController.initialize / adblocker fetch / DB migrations.
    setupWindowCrashHandlers(win)
    setupLogging()
    loadAppURL(win)
    win.show()
    if (process.env.NODE_ENV === 'development') win.webContents.openDevTools()

    // Heavy work deferred off critical path
    viewController = new ViewController(win)
    findbarService.init(win)
    win.webContents.on('did-finish-load', () => viewController?.syncTabsToWindows())

    // Wire menu + notification after controllers are ready, without blocking win.show()
    viewController
      .ready()
      .then(() => {
        const commandController = new CommandController(viewController!)
        menuApplication.rebuild(commandController.menuItems)
        // Deferred notification — out of critical startup path
        setTimeout(() => {
          if (Notification.isSupported()) {
            new Notification({ title: 'Minus Browser', body: 'Welcome to Minus Browser!' }).show()
          }
        }, 1500)
      })
      .catch((error) => {
        console.error('[ERROR] ViewController ready failed - ', error)
      })
  } catch (error) {
    alert('[ERROR] Create Window Error - ' + error)
    console.error('[ERROR] Create Window Error - ', error)
  }
}

async function requestDarwinMediaAccess(): Promise<void> {
  if (process.platform !== 'darwin') return
  for (const media of ['microphone', 'camera'] as const) {
    try {
      const status = systemPreferences.getMediaAccessStatus(media)
      if (status === 'not-determined') {
        const granted = await systemPreferences.askForMediaAccess(media)
        if (granted) {
          console.log(`${media} access granted!`)
        }
      } else if (status === 'denied') {
        console.warn(
          `${media} access denied at OS level — go to System Settings → Privacy & Security → ${media === 'microphone' ? 'Microphone' : 'Camera'} to enable`
        )
      }
    } catch (err) {
      console.error(`Failed to request ${media} access:`, err)
    }
  }
}

app.on('ready', () => {
  log.initialize()
  app.setAppUserModelId('com.minusbrowser.localdev')
})
app.on('before-quit', async (event) => {
  if (didRunBeforeQuit) return
  didRunBeforeQuit = true
  event.preventDefault()
  await flushPersistenceOnQuit()
  app.quit()
})
app.on('will-quit', flushPersistenceOnQuit)
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('render-process-gone', () => app.quit())

// Đối với Windows và Linux (Nhận url thông qua tham số argv)

app.on('second-instance', (_event, commandLine) => {
  if (browser) {
    if (browser.isMinimized()) browser.restore()
    if (!browser.isVisible()) browser.show()
    browser.focus()
  }
  // Windows passes the URL as one of the argv entries; Chromium may also add
  // flags, so scan every argument instead of assuming `pop()` is the URL.
  queueDeepLinkUrls(extractLaunchUrls(commandLine))
})

app.whenReady().then(async () => {
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
  // Parallelize: start media permission prompt concurrently with session init;
  // neither blocks the other more than necessary. Window creation still waits
  // for session (needs browserSession) but not for media prompts.
  const mediaPromise = requestDarwinMediaAccess()
  // initializeUserAgent() already ran at import time; sessionInitPromise was
  // kicked off by session/index.ts import — await it without blocking media.
  await sessionInitPromise
  // Let media run in background; don't block window show on it
  mediaPromise.catch((err) => console.error('mediaPromise error', err))
  await createWindow()
  appWindowReadyResolve?.()
  queueDeepLinkUrls(extractLaunchUrls(process.argv))
  if (menuApplication?.menu) Menu.setApplicationMenu(menuApplication?.menu)
})

// Đối với macOS (Nhận url thông qua sự kiện open-url)
app.on('open-url', (event, url) => {
  event.preventDefault()
  queueDeepLinkUrls(extractLaunchUrls([url]))
})
