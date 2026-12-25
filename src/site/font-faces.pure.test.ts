import { describe, expect, test } from 'vitest'
import { HEAD_FONTS } from './design-tokens'
import { fontFacesCss } from './font-faces'

const rules = fontFacesCss.split('\n')
const value = (rule: string, name: string) =>
  new RegExp(`[;{]${name}:([^;}]*)`).exec(rule)?.[1]

/** The file a browser takes a character from: the last rule that covers it. */
function fileOf(character: string, family: string, weight: number) {
  const code = character.codePointAt(0)!
  const covers = (rule: string) =>
    value(rule, 'unicode-range')!
      .split(',')
      .some((part) => {
        const [from, to = from] = part
          .slice(2)
          .split('-')
          .map((x) => Number.parseInt(x, 16))
        return from! <= code && code <= to!
      })
  const found = rules.findLast((rule) => {
    const [least, most = least] = value(rule, 'font-weight')!
      .split(' ')
      .map(Number)
    return (
      value(rule, 'font-family') === family &&
      least! <= weight &&
      weight <= most! &&
      covers(rule)
    )
  })
  return found && /url\(([^)]+)\)/.exec(found)?.[1]
}
const seed = (character: string, weight: number) =>
  fileOf(character, "'LINE Seed JP'", weight)

describe('fontFacesCss', () => {
  test('F03-AC222: Given a word of the service, When it is set in a heading or a button, Then one file of its weight has all its characters', () => {
    for (const word of ['スライド', '保存する', '公開中'])
      expect(new Set([...word].map((c) => seed(c, 700)))).toEqual(
        new Set([
          expect.stringMatching(/^\/fonts\/seed-700\.[0-9a-f]{16}\.woff2$/),
        ]),
      )
    expect(seed('設', 800)).toMatch(/^\/fonts\/seed-800\.[0-9a-f]{16}\.woff2$/)
  })

  test('F03-AC222: Given a kanji only people write, When it is in a name, Then a small file has it, one for each weight', () => {
    expect(seed('髙', 700)).toMatch(
      /^\/fonts\/seed-[0-9a-f]{16}\/700-9a80\.woff2$/,
    )
    expect(seed('髙', 800)).toMatch(
      /^\/fonts\/seed-[0-9a-f]{16}\/800-9a80\.woff2$/,
    )
    // One file covers U+9A80 to U+9AFF, and the next one begins after it.
    const at = (code: number) => seed(String.fromCodePoint(code), 700)
    expect(at(0x9a80)).toBe(at(0x9aff))
    expect(at(0x9b00)).toMatch(/\/700-9b00\.woff2$/)
  })

  test('F03-AC222: Given an English page, When it has letters, accents, digits, quotes and arrows, Then no Japanese file is asked for', () => {
    for (const character of 'Aaé9“”’…→×&') {
      expect(seed(character, 700)).toBeUndefined()
      expect(fileOf(character, 'Outfit', 700)).toMatch(/^\/fonts\/outfit\./)
    }
  })

  test('F03-AC222: Given every rule with a file, When its address is read, Then it is a file of the service, and nothing is asked of another site', () => {
    const files = rules.filter((rule) => rule.includes('url('))
    expect(files.length).toBeGreaterThan(300)
    for (const rule of files)
      expect(rule).toMatch(
        /src:url\(\/fonts\/[\w./-]+\.woff2\) format\('woff2'\)/,
      )
    expect(fontFacesCss).not.toMatch(/https?:/)
  })

  test('F03-AC223: Given a file that has not arrived, When text is drawn, Then every face swaps in later and a scaled local face stands in for Latin', () => {
    for (const rule of rules.filter((one) => one.includes('url(')))
      expect(value(rule, 'font-display')).toBe('swap')
    const standIns = rules.filter((rule) => rule.includes("'Outfit Fallback'"))
    expect(standIns).toHaveLength(2)
    for (const rule of standIns) {
      expect(rule).toContain('local(')
      expect(rule).not.toContain('url(')
      const size = Number.parseFloat(value(rule, 'size-adjust')!)
      // Outfit's own ascent and descent, whatever the scaling.
      expect(
        (Number.parseFloat(value(rule, 'ascent-override')!) * size) / 100,
      ).toBeCloseTo(100, 0)
      expect(
        (Number.parseFloat(value(rule, 'descent-override')!) * size) / 100,
      ).toBeCloseTo(26, 0)
    }
    expect(HEAD_FONTS).toMatch(
      /^Outfit, 'LINE Seed JP', 'Outfit Fallback', .*sans-serif$/,
    )
  })
})
