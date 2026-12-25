import { describe, expect, test } from 'vitest'
import { HEAD_FONTS } from './design-tokens'
import { fontFacesCss, nameFacesCss } from './font-faces'

const rules = [fontFacesCss, nameFacesCss].join('\n').split('\n')
const value = (rule: string, name: string) =>
  new RegExp(`[;{]${name}:([^;}]*)`).exec(rule)?.[1]

/** The first and last code point of each part of a rule's `unicode-range`. */
const spans = (rule: string) =>
  value(rule, 'unicode-range')!
    .split(',')
    .map((part) => {
      const [from, to = from] = part
        .slice(2)
        .split('-')
        .map((x) => Number.parseInt(x, 16))
      return [from!, to!] as const
    })

/** The file a browser takes a character from. */
function fileOf(character: string, family: string, weight: number) {
  const code = character.codePointAt(0)!
  const found = rules.find((rule) => {
    const [least, most = least] = value(rule, 'font-weight')!
      .split(' ')
      .map(Number)
    return (
      value(rule, 'font-family') === family &&
      least! <= weight &&
      weight <= most! &&
      spans(rule).some(([from, to]) => from <= code && code <= to)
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

  test('F03-AC222: Given the sheet every page waits for, When its rules are counted, Then it has the faces of the service’s own words alone, and the names’ are in the other', () => {
    expect(fontFacesCss.split('\n')).toHaveLength(5)
    expect(fontFacesCss).not.toMatch(/\/seed-[0-9a-f]{16}\//)
    for (const rule of nameFacesCss.split('\n'))
      expect(rule).toMatch(/\/seed-[0-9a-f]{16}\/(700|800)-[0-9a-f]+\.woff2/)
  })

  test.each(['700', '800'])(
    'F03-AC222: Given the rules of Japanese at %s, When their characters are listed, Then none is in two files, or a page would fetch both',
    (weight) => {
      const characters = rules
        .filter(
          (rule) =>
            value(rule, 'font-family') === "'LINE Seed JP'" &&
            value(rule, 'font-weight') === weight,
        )
        .flatMap(spans)
        .flatMap(([from, to]) =>
          Array.from({ length: to - from + 1 }, (_, at) => from + at),
        )
      expect(characters.length).toBeGreaterThan(20_000)
      expect(new Set(characters).size).toBe(characters.length)
    },
  )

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
    expect(rules.join('')).not.toMatch(/https?:/)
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
