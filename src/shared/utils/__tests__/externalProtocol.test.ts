import { describe, expect, it } from 'vitest'

import { isExternalProtocolUrl } from '../externalProtocol'

describe('isExternalProtocolUrl', () => {
  it('accepts any dynamic custom protocol, not a fixed allowlist', () => {
    expect(isExternalProtocolUrl('anc://xxxxxx')).toBe(true)
    expect(isExternalProtocolUrl('anc://callback?code=abc&state=123')).toBe(true)
    expect(isExternalProtocolUrl('myapp://auth/callback')).toBe(true)
    expect(isExternalProtocolUrl('com.vendor.app://oauth/callback?code=1')).toBe(true)
    expect(isExternalProtocolUrl('web+auth://login?token=abc')).toBe(true)
    expect(isExternalProtocolUrl('x-app+q1://open/path')).toBe(true)
    expect(isExternalProtocolUrl('CustomScheme://host')).toBe(true)
    expect(isExternalProtocolUrl('someapp:callback')).toBe(true)
  })

  it('accepts common OS-handled schemes', () => {
    expect(isExternalProtocolUrl('mailto:user@example.com')).toBe(true)
    expect(isExternalProtocolUrl('tel:+84900000000')).toBe(true)
  })

  it('rejects http/https because those are browsed in-app', () => {
    expect(isExternalProtocolUrl('http://example.com')).toBe(false)
    expect(isExternalProtocolUrl('https://example.com/auth')).toBe(false)
  })

  it('rejects dangerous/internal schemes', () => {
    expect(isExternalProtocolUrl('javascript:alert(1)')).toBe(false)
    expect(isExternalProtocolUrl('data:text/html,<h1>x</h1>')).toBe(false)
    expect(isExternalProtocolUrl('file:///etc/passwd')).toBe(false)
    expect(isExternalProtocolUrl('about:blank')).toBe(false)
    expect(isExternalProtocolUrl('blob:https://example.com/uuid')).toBe(false)
    expect(isExternalProtocolUrl('chrome://settings')).toBe(false)
    expect(isExternalProtocolUrl('vbscript:msgbox(1)')).toBe(false)
  })

  it('rejects empty/invalid input', () => {
    expect(isExternalProtocolUrl('')).toBe(false)
    expect(isExternalProtocolUrl('   ')).toBe(false)
    expect(isExternalProtocolUrl('not a url')).toBe(false)
  })
})
