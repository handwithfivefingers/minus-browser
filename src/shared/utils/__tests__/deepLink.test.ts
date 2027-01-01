import { describe, expect, it } from 'vitest'

import { extractLaunchUrls, parseLaunchUrl } from '../deepLink'

describe('deep link argument parsing', () => {
  it('extracts an http(s) URL from Windows launch argv', () => {
    const args = [
      'C:\\Users\\me\\AppData\\Local\\MinusBrowser\\app-0.6.7\\MinusBrowser.exe',
      '--allow-file-access-from-files',
      'https://example.com/oauth/callback?code=abc',
    ]
    expect(extractLaunchUrls(args)).toEqual(['https://example.com/oauth/callback?code=abc'])
  })

  it('handles quoted URLs and URLs that are not the last argument', () => {
    expect(parseLaunchUrl('"https://example.com/login?a=1&b=2"')).toBe('https://example.com/login?a=1&b=2')
    expect(
      extractLaunchUrls(['MinusBrowser.exe', 'https://example.com/first', '--from-other-app', 'http://localhost:3000'])
    ).toEqual(['https://example.com/first', 'http://localhost:3000'])
  })

  it('deduplicates repeated URLs while preserving order', () => {
    expect(extractLaunchUrls(['https://a.example/', 'https://b.example/', 'https://a.example/'])).toEqual([
      'https://a.example/',
      'https://b.example/',
    ])
  })

  it('ignores flags, app paths and unsafe/non-web schemes', () => {
    const args = [
      'C:\\Program Files\\MinusBrowser\\MinusBrowser.exe',
      '.',
      '--force',
      '--url=https://example.com',
      'anc://xxxxxx',
      'javascript:alert(1)',
      'file:///C:/secret.html',
      'not-a-url',
    ]
    expect(extractLaunchUrls(args)).toEqual([])
  })
})
