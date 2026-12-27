/** @jsxImportSource hono/jsx */
import { HEADER_MARKER } from '../maintenance/notice-band'
import { expect, test } from 'vitest'
import { SiteHeader } from '@/components/SiteHeader'
import { LOGO_SVG } from './logo'
import { serviceHeader } from './service-header'
import { withoutBfMarks } from './test-bf-marks'

const brand =
  '<header class="site-header"><div class="brand-room"><a class="brand" href="/" aria-label="slide.community">' +
  LOGO_SVG +
  '</a></div>'

const url = new URL('https://example.test/')

/** The way to another language, which LanguageMenu's own test looks into. */
const language = /<div class="language"[\s\S]*?<\/details><\/div>/

const upload = (word: string) =>
  `<a class="button-primary to-upload" href="/upload"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 18.5V4.5M8.5 10l5.5-5.5 5.5 5.5M4 17v6.5h20v-6.5"></path></svg><span>${word}</span></a>`

const cases = [
  [
    'Japanese fallback',
    <SiteHeader lang="ja" url={url} />,
    upload('アップロード') +
      '<span class="account" data-account="" data-sign-in="ログイン" data-decks="スライドの管理" data-communities="コミュニティの管理" data-notifications="お知らせ" data-unread="お知らせ({count})" data-menu="メニュー" data-profile="プロフィール" data-settings="設定" data-logout="ログアウト"></span><noscript><a href="/login">ログイン</a></noscript></header>',
  ],
  [
    'English fallback',
    <SiteHeader lang="en" url={url} account="shown" />,
    upload('Upload') +
      '<span class="account" data-account="" data-sign-in="Sign in" data-decks="Your slides" data-communities="Your communities" data-notifications="Notifications" data-unread="Notifications ({count})" data-menu="Menu" data-profile="Profile" data-settings="Settings" data-logout="Sign out"></span><noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'hidden account with child',
    <SiteHeader lang="ja" url={url} account="none">
      {'ignored'}
    </SiteHeader>,
    '</header>',
  ],
  [
    'escaped text',
    <SiteHeader lang="en" url={url} account="shown">
      {'<&"'}
    </SiteHeader>,
    upload('Upload') +
      '&lt;&amp;&quot;<noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'empty text',
    <SiteHeader lang="ja" url={url} account="shown">
      {''}
    </SiteHeader>,
    upload('アップロード') +
      '<noscript><a href="/login">ログイン</a></noscript></header>',
  ],
  [
    'zero',
    <SiteHeader lang="en" url={url} account="shown">
      {0}
    </SiteHeader>,
    upload('Upload') +
      '0<noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'element',
    <SiteHeader lang="en" url={url} account="shown">
      {<b>{'<&"'}</b>}
    </SiteHeader>,
    upload('Upload') +
      '<b>&lt;&amp;&quot;</b><noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  [
    'Japanese menu',
    serviceHeader('ja', url),
    upload('アップロード') +
      '<span class="account" data-account-menu="" data-service-menus="" data-cover-fallbacks="" bf-r="" bf-p="{&quot;lang&quot;:&quot;ja&quot;}"></span><noscript><a href="/login">ログイン</a></noscript></header>',
  ],
  [
    'English menu',
    serviceHeader('en', url),
    upload('Upload') +
      '<span class="account" data-account-menu="" data-service-menus="" data-cover-fallbacks="" bf-r="" bf-p="{&quot;lang&quot;:&quot;en&quot;}"></span><noscript><a href="/login">Sign in</a></noscript></header>',
  ],
  ['hidden menu', serviceHeader('en', url, { account: 'none' }), '</header>'],
  [
    'menu without the way to upload',
    serviceHeader('ja', url, { upload: 'none' }),
    '<span class="account" data-account-menu="" data-service-menus="" data-cover-fallbacks="" bf-r="" bf-p="{&quot;lang&quot;:&quot;ja&quot;}"></span><noscript><a href="/login">ログイン</a></noscript></header>',
  ],
] as const
test.each(cases)(
  'Given %s, When rendered, Then the header markup is preserved',
  (_, node, tail) => {
    const markup = withoutBfMarks(String(node))
    expect(markup.match(language)).not.toBeNull()
    expect(markup.replace(language, '')).toBe(brand + tail)
  },
)

test.each(['ja', 'en'] as const)(
  'F03-AC221: Given the %s header, When rendered, Then the brand links to the top, is named after the service, and draws the logo in the ink of the text',
  async (lang) => {
    const page = withoutBfMarks(String(<SiteHeader lang={lang} url={url} />))
    expect(page).toMatch(
      /<a class="brand" href="\/" aria-label="slide.community"\s*>/,
    )
    expect(page.match(/<svg class="logo"/g)).toHaveLength(1)
    expect(page.match(/fill="[^"]*"/g)).toEqual(['fill="currentColor"'])
  },
)

test('Given a header without an account area, When rendered, Then it still draws the same brand', async () => {
  const page = withoutBfMarks(
    String(<SiteHeader lang="en" url={url} account="none" />),
  )
  expect(page).toContain('aria-label="slide.community"')
  expect(page).not.toContain('data-account')
})

test('Given the marker, When compared with the header of the pages, Then it is the header that every page draws', async () => {
  expect(String(<SiteHeader lang="ja" url={url} />)).toContain(HEADER_MARKER)
  expect(String(<SiteHeader lang="en" url={url} account="none" />)).toContain(
    HEADER_MARKER,
  )
  for (const account of ['shown', 'none'] as const) {
    expect(String(serviceHeader('en', url, { account }))).toContain(
      HEADER_MARKER,
    )
  }
})
