import { describe, expect, test } from 'vitest'
import {
  charactersOf,
  isScreen,
  japaneseWords,
} from './ui-characters-query.mjs'

const read = (source, path = 'src/site/page.tsx') =>
  japaneseWords(path, source).map(({ text, heading }) => [text, heading])

describe('japaneseWords', () => {
  test('Given strings, templates and markup, When read, Then each text with Japanese is found and comments are not', () => {
    const source = `
      // 注釈は画面に出ない
      /** 説明も出ない */
      const lead = 'スライドを共有'
      const count = (n) => \`合わせて \${n} 本の発表\`
      const view = <p className="note">保存 <b>済み</b></p>
      const english = 'Share slides'
    `
    expect(read(source)).toEqual([
      ['スライドを共有', false],
      ['合わせて ', false],
      [' 本の発表', false],
      ['保存 ', false],
      ['済み', false],
    ])
  })

  test('Given a property, a variable or an element of a heading, When read, Then its text is marked as a heading', () => {
    expect(
      read(`const t = { loginTitle: '入口', effectsHeading: () => \`効き目 \${n}\`, note: '補足' }
        const title = '題'
        const view = <section><h2>節の題</h2><h4>小見出し</h4></section>`),
    ).toEqual([
      ['入口', true],
      ['効き目 ', true],
      ['補足', false],
      ['題', true],
      ['節の題', true],
      ['小見出し', false],
    ])
  })

  test('Given a sentence, When read, Then it is left out, since it is not set in the faces', () => {
    expect(
      read("const t = { note: '保存できませんでした。', save: '保存' }"),
    ).toEqual([['保存', false]])
  })

  test('Given an article to read, When read, Then only its headings are found', () => {
    expect(
      read(
        '<article><h2>受け取れないとき</h2><p>本文の言葉</p></article>',
        'src/help/articles/sharing/zip.tsx',
      ),
    ).toEqual([['受け取れないとき', true]])
  })

  test('Given a .ts file with a type assertion in angle brackets, When read, Then it is not taken for markup', () => {
    expect(read("const a = <string>'字'", 'src/site/a.ts')).toEqual([
      ['字', false],
    ])
  })

  test('Given a file without text or without Japanese, When read, Then nothing is found', () => {
    expect(read('')).toEqual([])
    expect(read("export const a = 'x'")).toEqual([])
  })
})

test('Given words, When their characters are asked for, Then each comes once, in order, apart for labels and headings, without Latin letters and signs', () => {
  expect(
    charactersOf([
      { text: '公開 URL を公開→', heading: false },
      { text: '公演(Ａ)、髙𠮷', heading: true },
    ]),
  ).toEqual({
    labels: ['を', '公', '開'],
    headings: ['、', '公', '演', '髙', '𠮷', 'Ａ'],
  })
  expect(charactersOf([])).toEqual({ labels: [], headings: [] })
})

test.each([
  ['src/site/service-page.tsx', true],
  ['components/ShareButton.tsx', true],
  ['src/share/viewer-text.ts', true],
  ['src/share/viewer.test.ts', false],
  ['src/test-platform.ts', false],
  ['src/profile/test-picture.ts', false],
  ['src/app/route-table.gen.ts', false],
  ['src/site/fonts.generated.ts', false],
  ['src/help/articles/sharing/page-url.tsx', true],
  ['src/operator/pages.ts', false],
  ['src/mcp/tools.ts', false],
  ['src/mcp/oauth-consent-pages.tsx', true],
  ['src/translations/name-prompt.ts', false],
  ['src/translations/preference-page.tsx', true],
  ['src/articles/editor.css', false],
])(
  'Given %s, When asked whether it holds words of a screen, Then %s',
  (path, expected) => {
    expect(isScreen(path)).toBe(expected)
  },
)
