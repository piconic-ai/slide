import { expect, test } from 'vitest'
import { headerRules } from './service-assets-headers.mjs'

const names = (count) => Array.from({ length: count }, (_, i) => `file${i}.js`)
const fixed = names(9)
const ruleCount = (headers) => headers.match(/^\//gmu).length

test('Given 10 or 300 hashed chunks, When generating headers, Then both builds use the same 13 rules', () => {
  const build = (count) =>
    headerRules(
      [
        'router.js',
        'picture-client.js',
        'app.1234567890abcdef1234.css',
        ...Array.from({ length: count }, (_, i) => `chunk${i}-Ab_cd-12.js`),
      ],
      fixed,
    )
  expect(ruleCount(build(10))).toBe(13)
  expect(build(300)).toBe(build(10))
})

test('Given no files, When generating headers, Then only the two wildcard rules remain', () => {
  expect(ruleCount(headerRules([], []))).toBe(2)
})

test('Given exactly 100 rules, When generating headers, Then all rules are emitted', () => {
  expect(ruleCount(headerRules(names(89), fixed))).toBe(100)
})

test.each([90, 101])(
  'Given %i unhashed files, When generating more than 100 rules, Then staging fails explicitly',
  (count) => {
    expect(() => headerRules(names(count), fixed)).toThrow(
      `_headers: ${count + 11} rules exceed the limit of 100`,
    )
  },
)

test('Given router.js and nested unhashed files, When generating headers, Then each replaces the earlier immutable value before revalidation', () => {
  const files = ['router.js', 'sub/client.js', '.vite/manifest.json']
  const headers = headerRules(files, ['embed.js'])
  const revalidate = '  Cache-Control: public, max-age=0, must-revalidate'
  expect(headers.split(/\n(?=\/)/u)).toEqual([
    "/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'none'; frame-ancestors 'none'",
    '/components/assets/*\n  Cache-Control: public, max-age=31536000, immutable',
    ...files.map(
      (file) => `/components/assets/${file}\n  ! Cache-Control\n${revalidate}`,
    ),
    `/embed.js\n${revalidate}\n`,
  ])
})
