import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'
import { filesBelow } from './route-table.mjs'
import { uiCharacters } from './ui-characters.mjs'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const FONTS = join(ROOT, 'public/fonts')
const listed = JSON.parse(
  readFileSync(join(ROOT, 'src/site/fonts.generated.json'), 'utf8'),
)
const hash = (data) =>
  createHash('sha256').update(data).digest('hex').slice(0, 16)

/** Whether a `unicode-range` covers a character. */
const covers = (range, character) =>
  range.split(',').some((part) => {
    const [from, to = from] = part
      .slice(2)
      .split('-')
      .map((x) => Number.parseInt(x, 16))
    const code = character.codePointAt(0)
    return from <= code && code <= to
  })

test.each([
  ['labels', '700'],
  ['headings', '800'],
])(
  'F03-AC222: Given the %s of the screens, When their characters are set against the main file at %s, Then none is missing',
  (group, weight) => {
    const characters = uiCharacters()[group]
    expect(characters.length).toBeGreaterThan(200)
    const missing = characters.filter(
      (one) => !covers(listed.main[weight].range, one),
    )
    // A missing one still shows, from a small file of its own. Bring it into
    // the main file with `uv run scripts/build-fonts.py`.
    expect(missing).toEqual([])
  },
)

test('F03-AC222: Given the built files, When they are set against the list the stylesheet is made from, Then both name the same files, and each name holds the hash of what is served for a year', () => {
  const main = [
    listed.outfit.file,
    ...Object.values(listed.main).map(({ file }) => file),
  ]
  for (const file of main)
    expect(file).toContain(`.${hash(readFileSync(join(FONTS, file)))}.`)
  const { folder, first, common } = listed.names
  const names = ['700', '800'].flatMap((weight) =>
    [...first, ...common.map((_, n) => `common-${n}`)].map(
      (part) => `${weight}-${part}.woff2`,
    ),
  )
  expect(folder).toBe(
    `seed-${hash(Buffer.concat(names.map((name) => readFileSync(join(FONTS, folder, name)))))}`,
  )
  expect(readdirSync(join(FONTS, folder)).sort()).toEqual([...names].sort())
  expect(readdirSync(FONTS).sort()).toEqual(
    [...main, folder, 'OFL-LINE-Seed-JP.txt', 'OFL-Outfit.txt'].sort(),
  )
})

// Family and given names of the kind a list of slides or people shows.
const NAMES =
  '山田太郎 佐藤花子 田中一郎 鈴木次郎 高橋健太 伊藤美咲 渡辺直樹 中村翔 小林優 加藤彩 吉田拓海 斎藤舞 松本陽 井上悠斗 木村結衣 清水蓮 山口葵 阿部圭 森本隆 池田真由'

test('F03-AC222: Given twenty names in Japanese, When the files they need besides the main one are weighed, Then they are at most 120 KB at each weight', () => {
  const { folder, first, common, size } = listed.names
  for (const weight of ['700', '800']) {
    const parts = new Set()
    for (const character of NAMES.replaceAll(' ', '')) {
      if (covers(listed.main[weight].range, character)) continue
      const often = common.findIndex((range) => covers(range, character))
      const start = Math.floor(character.codePointAt(0) / size) * size
      const part = often < 0 ? start.toString(16) : `common-${often}`
      expect([...first, `common-${often}`]).toContain(part)
      parts.add(part)
    }
    const bytes = [...parts].reduce(
      (sum, part) =>
        sum + statSync(join(FONTS, folder, `${weight}-${part}.woff2`)).size,
      0,
    )
    expect(bytes).toBeLessThanOrEqual(120 * 1024)
  }
})

/**
 * Documents with styles of their own that keep to the faces of the device:
 * what an author made, what other sites frame, and what shows when the
 * service is down.
 */
const WITHOUT = {
  'src/communities/external-viewer-page.tsx': 'framed by the viewer and blogs',
  'src/covers/shot-frame.ts': 'the frame a cover is taken in',
  'src/embed/pages.tsx': 'framed by blogs',
  'src/maintenance/maintenance-style.ts': 'shown while the service is down',
  'src/operator/pages.ts': 'the operator’s own host, which serves no files',
  'src/uploads/content-policy.ts': 'a file of an author',
}

test('F03-AC222: Given every policy that lets styles in, When it is read, Then a screen of the service also lets in the faces from its own origin, and the others are listed', () => {
  const policies = filesBelow('src')
    .map((path) => `src/${path}`)
    .filter((path) => /\.tsx?$/.test(path) && !/\.test\.|\/test-/.test(path))
    .map((path) => [path, readFileSync(join(ROOT, path), 'utf8')])
    // Moving a policy from inline styles to the sheet is not making one.
    .map(([path, text]) => [
      path,
      text.replace(/\.replace\(\s*"style-src[^)]*\)/g, ''),
    ])
    .filter(([, text]) => /style-src '(?:self|unsafe-inline|sha256)/.test(text))
  expect(policies.length).toBeGreaterThan(8)
  // A file may make more than one policy, so they are counted.
  const count = (text, pattern) => text.match(pattern)?.length ?? 0
  const closed = policies
    .filter(
      ([, text]) =>
        count(text, /style-src '(?:self|unsafe-inline|sha256)/g) >
        count(text, /font-src 'self'|\$\{SHELL_SOURCES\}/g),
    )
    .map(([path]) => path)
  expect(closed.sort()).toEqual(Object.keys(WITHOUT).sort())
})
