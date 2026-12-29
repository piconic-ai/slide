import { expect, test } from 'vitest'
import { LANG_NAMES, LANGS } from '../src/site/i18n'
import { LanguageMenu } from './LanguageMenu'

const draw = (lang: 'ja' | 'en', address: string, routed?: boolean) =>
  String(
    <LanguageMenu
      lang={lang}
      url={new URL(address, 'https://example.test')}
      routed={routed}
    />,
  )

test.each([
  ['ja', '表示言語: 日本語', '日本語'],
  ['en', 'Language: English', 'English'],
] as const)(
  'F03-AC280: Given a page in %s, When drawn, Then the menu is named %s and shows %s beside the globe',
  (lang, named, shown) => {
    const markup = draw(lang, '/help')
    expect(markup).toContain(`<summary aria-label="${named}">`)
    expect(markup).toContain(`</svg><span>${shown}</span></summary>`)
    expect(markup).toMatch(/<svg [^>]*aria-hidden="true"/)
  },
)

test('F03-AC251: Given every language of the service, When drawn, Then each stands once by its own name, and only the one on screen is no link', () => {
  const markup = draw('ja', '/help')
  const items = [...markup.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(
    ([, it]) => it,
  )
  expect(items).toEqual(
    LANGS.map((lang) =>
      lang === 'ja'
        ? `<span lang="ja" aria-current="true">${LANG_NAMES.ja}</span>`
        : `<a href="/help?lang=${lang}" lang="${lang}" hreflang="${lang}">${LANG_NAMES[lang]}</a>`,
    ),
  )
})

test('F03-AC251: Given a page with a query, When drawn, Then the way to the other language keeps it, and escapes what is written in it', () => {
  expect(draw('en', '/help?q=<"&empty=&lang=en#part')).toContain(
    '<a href="/help?q=%3C%22&amp;empty=&amp;lang=ja" lang="ja" hreflang="ja">日本語</a>',
  )
})

test('F03-AC233: Given a page the router brings, When drawn, Then its links come along with the page, and on any other page they do not', () => {
  expect(draw('ja', '/')).toContain('bf-region="language"')
  expect(draw('ja', '/', false)).not.toContain('bf-region')
})
