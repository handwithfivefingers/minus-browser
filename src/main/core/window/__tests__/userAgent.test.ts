// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { getClientHintBrands, getClientHintFullVersionList, sanitizeUserAgent } from '../userAgent'

describe('userAgent', () => {
  it('strips Electron/MinusBrowser tokens and normalizes the Chrome version', () => {
    const raw =
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) MinusBrowser/0.6.7 Chrome/150.0.7871.46 Electron/43.4.0 Safari/537.36'
    const clean = sanitizeUserAgent(raw)
    expect(clean).not.toContain('Electron')
    expect(clean).not.toContain('MinusBrowser')
    expect(clean).not.toContain('150.0.7871.46')
    expect(clean).toContain('Chrome/150.0.0.0')
    expect(clean).toContain('Safari/537.36')
  })

  it('builds stock Chrome Client Hints brands including Google Chrome', () => {
    const brands = getClientHintBrands('150')
    expect(brands).toContain('"Chromium";v="150"')
    expect(brands).toContain('"Google Chrome";v="150"')
    expect(brands).not.toContain('Electron')
    expect(brands).not.toContain('MinusBrowser')

    const full = getClientHintFullVersionList('150.0.7871.46')
    expect(full).toContain('"Google Chrome";v="150.0.7871.46"')
    expect(full).not.toContain('Electron')
  })
})
