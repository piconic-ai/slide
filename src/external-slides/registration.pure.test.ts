import { expect, test } from 'vitest'
import { parseRegistration } from './registration'

test.each([
  ['', 'url_invalid'],
  ['   ', 'url_invalid'],
  ['//example.org/talk', 'url_invalid'],
  ['example.org/talk', 'url_invalid'],
  ['https://exam\nple.org', 'url_invalid'],
  ['<script>alert(1)</script>', 'url_invalid'],
  ['ftp://example.org/file', 'url_scheme'],
  ['file:///slide.html', 'url_scheme'],
  ['data:text/plain,slide', 'url_scheme'],
  ['javascript:void(0)', 'url_scheme'],
  ['https://author@example.org/', 'url_credentials'],
  ['http://author:password@example.org/', 'url_credentials'],
  ['https://example.org/' + 'a'.repeat(2000), 'url_too_long'],
  ['https://example.org/' + '🍵'.repeat(250), 'url_too_long'],
])(
  'F47-AC3: Given %s, When registering, Then the refusal is %s',
  (url, reason) => {
    expect(parseRegistration(url)).toEqual({ ok: false, reason })
  },
)

function parsed(url: string) {
  const result = parseRegistration(url)
  if (!result.ok) throw new Error(result.reason)
  return result.value
}

test('F47-AC4: Given differently written sources for the same document, When comparing them, Then their keys match while the original HTTP address remains usable', () => {
  const source = parsed(
    '  http://WWW.Example.org./talk/?b=2&utm_source=x&a=1#intro  ',
  )
  expect(source.link.url).toBe(
    'http://www.example.org./talk/?b=2&utm_source=x&a=1#intro',
  )
  expect(source.normalized).toBe(
    parsed('https://example.org/talk?a=1&b=2').normalized,
  )
})

test.each([
  ['https://example.org:443/a', 'https://example.org:8443/a'],
  ['https://example.org/a?q=1&q=2', 'https://example.org/a?q=2&q=1'],
  ['https://example.org/A', 'https://example.org/a'],
])(
  'F47-AC4: Given distinct document addresses %s and %s, When comparing, Then both keep their own key',
  (first, second) => {
    expect(parsed(first).normalized).not.toBe(parsed(second).normalized)
  },
)

test('F47-AC3: Given an international host and path, When registering, Then the source and its ASCII spelling identify the same document', () => {
  expect(parsed('https://例え.jp/資料').normalized).toBe(
    parsed('https://xn--r8jz45g.jp/%E8%B3%87%E6%96%99').normalized,
  )
})

test.each([
  ['F47-AC33', 'http://talk/6'],
  ['F47-AC33', 'https://localhost:8443/a'],
  ['F47-AC33', 'https://talk./6'],
  ['F47-AC33', 'https://www.talk/6'],
  ['F47-AC34', 'https://192.0.2.1/a'],
  ['F47-AC34', 'https://[2001:db8::1]/a'],
  ['F47-AC34', 'http://0x7f000001/a'],
])('%s: Given %s, When registering it, Then the host is refused', (_, url) => {
  expect(parseRegistration(url)).toEqual({
    ok: false,
    reason: 'url_not_public',
  })
})
