import { describe, expect, it } from 'vitest'

import { classifyOmniboxInput, parseEngineInput } from '../search-engine'

describe('classifyOmniboxInput (Zen-style URL vs search)', () => {
  it('treats single words and phrases as default-engine searches', () => {
    expect(classifyOmniboxInput('vitest')).toMatchObject({
      kind: 'search',
      url: 'https://www.google.com/search?q=vitest',
    })
    expect(classifyOmniboxInput('a')).toMatchObject({
      kind: 'search',
      url: 'https://www.google.com/search?q=a',
    })
    expect(classifyOmniboxInput('hello world')).toMatchObject({
      kind: 'search',
      url: 'https://www.google.com/search?q=hello%20world',
    })
  })

  it('treats domains, localhost, IPv4 and IPv6 as URLs', () => {
    expect(classifyOmniboxInput('example.com')).toMatchObject({ kind: 'url', url: 'https://example.com' })
    expect(classifyOmniboxInput('sub.example.com/path?q=1')).toMatchObject({
      kind: 'url',
      url: 'https://sub.example.com/path?q=1',
    })
    expect(classifyOmniboxInput('localhost:3000')).toMatchObject({ kind: 'url', url: 'http://localhost:3000' })
    expect(classifyOmniboxInput('127.0.0.1:8080')).toMatchObject({ kind: 'url', url: 'http://127.0.0.1:8080' })
    expect(classifyOmniboxInput('[::1]:8080')).toMatchObject({ kind: 'url', url: 'http://[::1]:8080' })
    expect(classifyOmniboxInput('2001:db8::1')).toMatchObject({ kind: 'url', url: 'http://[2001:db8::1]' })
  })

  it('supports IDN/punycode domains', () => {
    expect(classifyOmniboxInput('xn--e1afmkfd.xn--p1ai')).toMatchObject({
      kind: 'url',
      url: 'https://xn--e1afmkfd.xn--p1ai',
    })
    expect(classifyOmniboxInput('münchen.de')).toMatchObject({ kind: 'url', url: 'https://münchen.de' })
  })

  it('does not misclassify underscores, emails or colon words as domains', () => {
    for (const input of ['my_site.com', 'EMAIL@GMAIL.COM', 'npm:test', 'hello:world', 'example.com:99999']) {
      expect(classifyOmniboxInput(input).kind, input).toBe('search')
    }
  })

  it('keeps explicit schemes unchanged', () => {
    expect(classifyOmniboxInput('https://example.com/a')).toMatchObject({
      kind: 'url',
      url: 'https://example.com/a',
    })
    expect(classifyOmniboxInput('ftp://files.com')).toMatchObject({ kind: 'url', url: 'ftp://files.com' })
  })
})

describe('parseEngineInput (Zen site search)', () => {
  it('offers Space/Tab activation for bare aliases without searching Google', () => {
    expect(parseEngineInput('@yt')).toMatchObject({ activationAlias: '@yt', isSiteSearch: false })
    expect(parseEngineInput('youtube')).toMatchObject({ activationAlias: 'youtube', isSiteSearch: false })
    expect(classifyOmniboxInput('@yt').kind).toBe('empty')
    expect(classifyOmniboxInput('youtube').kind).toBe('empty')
  })

  it('enters site-search mode once a prefix is committed with Space/Tab', () => {
    expect(parseEngineInput('@yt react hooks')).toMatchObject({
      isSiteSearch: true,
      engine: { id: 'youtube' },
      term: 'react hooks',
    })
    expect(classifyOmniboxInput('@yt react hooks')).toMatchObject({
      kind: 'search',
      url: 'https://www.youtube.com/results?search_query=react%20hooks',
    })
    expect(classifyOmniboxInput('github minus-browser')).toMatchObject({
      kind: 'search',
      url: 'https://github.com/search?q=minus-browser',
    })
    expect(classifyOmniboxInput('@g react')).toMatchObject({
      kind: 'search',
      url: 'https://www.google.com/search?q=react',
    })
  })
})
