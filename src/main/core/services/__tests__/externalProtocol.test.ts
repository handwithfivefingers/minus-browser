// @vitest-environment node
import { shell } from 'electron'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { installExternalProtocolHandlers, openExternalProtocol } from '../externalProtocol'

describe('external protocol service', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('hands any custom protocol URL to the OS via shell.openExternal', () => {
    expect(openExternalProtocol('anc://callback?code=123')).toBe(true)
    expect(shell.openExternal).toHaveBeenCalledWith('anc://callback?code=123')
    expect(openExternalProtocol('com.vendor.app://oauth?token=abc')).toBe(true)
    expect(shell.openExternal).toHaveBeenCalledWith('com.vendor.app://oauth?token=abc')
    expect(openExternalProtocol('web+auth://login?state=xyz')).toBe(true)
    expect(shell.openExternal).toHaveBeenCalledWith('web+auth://login?state=xyz')
  })

  it('does not forward http(s) or dangerous schemes to the OS', () => {
    expect(openExternalProtocol('https://example.com')).toBe(false)
    expect(openExternalProtocol('javascript:alert(1)')).toBe(false)
    expect(shell.openExternal).not.toHaveBeenCalled()
  })

  it('intercepts custom-scheme navigations and window.open calls', () => {
    const listeners: Record<string, (...args: any[]) => void> = {}
    let openHandler: ((details: { url: string }) => any) | undefined
    const wc: any = {
      session: { id: 'browser-session' },
      on: vi.fn((event: string, cb: (...args: any[]) => void) => {
        listeners[event] = cb
      }),
      setWindowOpenHandler: vi.fn((handler) => {
        openHandler = handler
      }),
    }

    installExternalProtocolHandlers(wc)

    const preventDefault = vi.fn()
    listeners['will-navigate']({ preventDefault }, 'anc://xxxxxx')
    expect(preventDefault).toHaveBeenCalled()
    expect(shell.openExternal).toHaveBeenCalledWith('anc://xxxxxx')

    expect(openHandler?.({ url: 'anc://yyyyyy' })).toEqual({ action: 'deny' })
    expect(shell.openExternal).toHaveBeenCalledWith('anc://yyyyyy')
    expect(openHandler?.({ url: 'https://accounts.example.com/login' })).toEqual({
      action: 'allow',
      overrideBrowserWindowOptions: { webPreferences: { session: { id: 'browser-session' } } },
    })

    const framePreventDefault = vi.fn()
    listeners['will-frame-navigate']({ preventDefault: framePreventDefault, url: 'anc://zzzzzz' })
    expect(framePreventDefault).toHaveBeenCalled()
    expect(shell.openExternal).toHaveBeenCalledWith('anc://zzzzzz')
  })
})
