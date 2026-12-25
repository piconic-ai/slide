/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { SiteFooter } from '@/components/SiteFooter'
import { REPOSITORY_URL } from './footer'
import { withoutBfMarks } from './test-bf-marks'

test('F03-AC233: Given the Japanese home page, When rendered, Then the footer preserves its markup', () => {
  const html = String(
    <SiteFooter lang="ja" url={new URL('https://example.test/')} />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<footer class="site-footer"><nav><a href="/help">ヘルプ</a><a href="/terms">規約</a><a href="/privacy">プライバシー</a><a href="/contact">お問い合わせ</a><a class="github-link" href="https://github.com/piconic-ai/slide" rel="noopener noreferrer" aria-label="GitHub のリポジトリ"><svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><!-- Octicons mark-github, Copyright (c) GitHub, Inc., MIT License. https://github.com/primer/octicons/blob/main/LICENSE --><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"></path></svg></a></nav><p role="group" aria-label="表示言語" data-language-links="" bf-region="language"><strong lang="ja" aria-current="true">日本語</strong> / <a href="/?lang=en" lang="en" hreflang="en">English</a></p></footer>',
  )
})

test('F03-AC233: Given an English page with reserved query characters, When rendered, Then the footer preserves its markup', () => {
  const html = String(
    <SiteFooter
      lang="en"
      url={new URL('https://example.test/help?lang=en&q=<"&empty=#part')}
      routed={true}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<footer class="site-footer"><nav><a href="/help">Help</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/contact">Contact</a><a class="github-link" href="https://github.com/piconic-ai/slide" rel="noopener noreferrer" aria-label="GitHub repository"><svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><!-- Octicons mark-github, Copyright (c) GitHub, Inc., MIT License. https://github.com/primer/octicons/blob/main/LICENSE --><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"></path></svg></a></nav><p role="group" aria-label="Language" data-language-links="" bf-region="language"><a href="/help?lang=ja&amp;q=%3C%22&amp;empty=" lang="ja" hreflang="ja">日本語</a> / <strong lang="en" aria-current="true">English</strong></p></footer>',
  )
})

test('F03-AC233: Given a maintenance page, When rendered, Then the footer preserves its markup', () => {
  const html = String(
    <SiteFooter
      lang="ja"
      url={new URL('https://example.test/maintenance')}
      routed={false}
    />,
  )
  expect(withoutBfMarks(html)).toBe(
    '<footer class="site-footer"><nav><a href="/help">ヘルプ</a><a href="/terms">規約</a><a href="/privacy">プライバシー</a><a href="/contact">お問い合わせ</a><a class="github-link" href="https://github.com/piconic-ai/slide" rel="noopener noreferrer" aria-label="GitHub のリポジトリ"><svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true" focusable="false"><!-- Octicons mark-github, Copyright (c) GitHub, Inc., MIT License. https://github.com/primer/octicons/blob/main/LICENSE --><path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z"></path></svg></a></nav><p role="group" aria-label="表示言語" data-language-links=""><strong lang="ja" aria-current="true">日本語</strong> / <a href="/maintenance?lang=en" lang="en" hreflang="en">English</a></p></footer>',
  )
})

const render = (lang: 'ja' | 'en') =>
  withoutBfMarks(
    String(
      <SiteFooter lang={lang} url={new URL('https://slide.example/help')} />,
    ),
  )

const link = (markup: string) =>
  markup.match(/<a\s[^>]*class="github-link"[\s\S]*?<\/a\s*>/)?.[0] ?? ''

test('F03-AC92: Given the footer, When it is drawn, Then the repository URL is the one constant, https://github.com/piconic-ai/slide', () => {
  expect(REPOSITORY_URL).toBe('https://github.com/piconic-ai/slide')
  expect(link(render('ja'))).toContain(`href="${REPOSITORY_URL}"`)
})

test.each([
  ['ja', 'GitHub のリポジトリ'],
  ['en', 'GitHub repository'],
] as const)(
  'F03-AC93: Given a %s page, When the footer is drawn, Then the link is named "%s" and its icon is an inline SVG hidden from readers',
  (lang, name) => {
    const markup = link(render(lang))
    expect(markup).toContain(`aria-label="${name}"`)
    expect(markup).toMatch(/<svg[^>]*aria-hidden="true"/)
    expect(markup).toContain('fill="currentColor"')
    expect(markup).toContain('viewBox="0 0 16 16"')
    // Only text-free inline markup: no image and no stylesheet is fetched.
    expect(markup).not.toMatch(/<img|<image|url\(|href="[^"]*\.svg/)
  },
)

test('F03-AC95: Given the footer, When the link is drawn, Then it opens in the same tab with rel noopener noreferrer', () => {
  const markup = link(render('ja'))
  expect(markup).toContain('rel="noopener noreferrer"')
  expect(markup).not.toContain('target=')
})

test('F03-AC93: Given the footer, When the icon is drawn, Then one comment in it keeps the Octicons copyright and MIT notice, and the name and URL are unchanged', () => {
  const markup = link(render('en'))
  expect(markup.match(/<!--/g)).toHaveLength(1)
  expect(markup).toMatch(
    /<!--[^>]*Octicons mark-github, Copyright \(c\) GitHub, Inc\., MIT License\.\s*https:\/\/github\.com\/primer\/octicons\/blob\/main\/LICENSE\s*-->/,
  )
  expect(markup).toContain('aria-label="GitHub repository"')
  expect(markup).toContain(`href="${REPOSITORY_URL}"`)
})

test.each(['ja', 'en'] as const)(
  'F34-AC29: Given a %s page, When the footer is drawn, Then it names no operator and links outside the service only to the repository',
  (lang) => {
    const markup = render(lang)
    expect(markup).not.toMatch(/運営者|Operated by|kobaken|x\.com/)
    const outside = [...markup.matchAll(/href="(https?:\/\/[^"]*)"/g)].map(
      (match) => match[1],
    )
    expect(outside).toEqual([REPOSITORY_URL])
  },
)
