import { expect, test, vi } from 'vitest'
import * as readingComponent from '@/components/ViewerReading'
import { postPrefixes, postUrl } from './share-links'
import { withoutBfMarks } from '../site/test-bf-marks'
import type { Lang } from '../site/i18n'
import { viewerActions, type ViewerActionsView } from './viewer-actions'

const SHARE = 'https://slide.example/@owner/talk'
const view = (over: Partial<ViewerActionsView> = {}): ViewerActionsView => ({
  handle: 'owner',
  translationExpected: false,
  title: 'Good talk',
  slide: '/@owner/talk',
  shareUrl: SHARE,
  embedCode: null,
  controls: 'none',
  editPath: null,
  ...over,
})

/** The share menu's markup, without the rest of the actions. */
const shareMenu = (over: Partial<ViewerActionsView> = {}, lang: Lang = 'ja') =>
  /<details class="action-menu share-menu" data-menu[^>]*>([\s\S]*?)<\/details>/.exec(
    String(viewerActions(view(over), lang, null))
      .replace(/<!--[\s\S]*?-->/gu, '')
      .replace(/<!--[\s\S]*?-->/gu, '')
      .replace(/ bf="[^"]+"/gu, ''),
  )?.[1] ?? ''

/** The opening tag of the one element that has the attribute. */
function tagWith(menu: string, attribute: string) {
  const tags = menu.match(/<[a-z]+\b[^>]*>/g) ?? []
  const found = tags.filter((tag) => tag.includes(attribute))
  expect(found).toHaveLength(1)
  return found[0] ?? ''
}

/** An attribute's value as a browser reads it. */
const valueOf = (tag: string, name: string) =>
  (new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '')
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

test('F03-AC13: Given the viewer of slides, When the share menu is drawn, Then “copy link” copies the field holding the URL of the slides, which is shown', () => {
  const menu = shareMenu()
  const field = tagWith(menu, 'id="share-url"')
  expect(valueOf(field, 'value')).toBe(SHARE)
  expect(field).not.toMatch(/\shidden\b/)
  expect(menu).toMatch(
    /<button type="button" data-viewer-copy="share-url"[^>]*>\s*<span class="copy-label"[\s\S]*?<span class="copy-idle">URL をコピー<\/span\s*><span class="copy-done">コピーしました<\/span>/,
  )
})

test('F03-AC15: Given slides that have told no page yet, When the share menu is drawn, Then copying the page’s URL and its field are hidden', () => {
  const menu = shareMenu()
  const button = tagWith(menu, 'data-share-page')
  expect(valueOf(button, 'data-viewer-copy')).toBe('viewer-page-url')
  expect(button).toMatch(/\shidden\b/)
  expect(menu).toContain(
    '<span class="copy-idle">いま見ているページの URL をコピー</span',
  )
  const field = tagWith(menu, 'id="viewer-page-url"')
  expect(field).toMatch(/\shidden\b/)
  // Until a page is told, the page's URL is the URL of the slides.
  expect(valueOf(field, 'value')).toBe(SHARE)
})

test.each([
  ['a plain title', 'Good talk'],
  ['a title with quotes and markup', `"><script>alert('1')</script> & more`],
])(
  'F03-AC16: Given %s, When the share menu is drawn, Then the two post links open the compose screens in a new tab with the title and the URL of the slides',
  (_, title) => {
    const menu = shareMenu({ title })
    expect(menu).not.toContain('<script')
    const prefixes = postPrefixes(title)
    const links = menu.match(/<a\b[^>]*data-share-post[^>]*>/g) ?? []
    expect(links).toHaveLength(2)
    for (const [index, prefix] of [prefixes.x, prefixes.bluesky].entries()) {
      const link = links[index] ?? ''
      expect(valueOf(link, 'href')).toBe(postUrl(prefix, SHARE))
      // The script appends the page's URL to this.
      expect(valueOf(link, 'data-share-post')).toBe(prefix)
      expect(valueOf(link, 'target')).toBe('_blank')
      expect(valueOf(link, 'rel')).toBe('noopener noreferrer')
    }
    expect(menu).toMatch(/>X に投稿<\/a\s*>/)
    expect(menu).toMatch(/>Bluesky に投稿<\/a\s*>/)
  },
)

test('F03-AC18: Given the share menu, When it is drawn, Then both copy buttons name what to show once copied and the status line a screen reader reads', () => {
  const menu = shareMenu()
  const buttons = menu.match(/<button\b[^>]*data-viewer-copy=[^>]*>/g) ?? []
  expect(buttons).toHaveLength(2)
  expect(menu.match(/class="copy-done">コピーしました</g)).toHaveLength(2)
  expect(menu).toContain(
    '<p class="share-status" id="share-status" role="status"></p>',
  )
})

test('F03-AC19: Given the share menu, When it is drawn, Then sharing with another app is hidden until the script finds the browser can, and carries the title', () => {
  const button = tagWith(
    shareMenu({ title: 'A "quoted" talk' }),
    'data-viewer-native-share',
  )
  expect(button).toMatch(/\shidden\b/)
  expect(shareMenu({ title: 'A "quoted" talk' })).toContain(
    'ほかのアプリで共有',
  )
})

test('F03-AC13, F03-AC16, F03-AC19: Given the English viewer, When the share menu is drawn, Then every item is worded in English', () => {
  const menu = shareMenu({}, 'en')
  for (const words of [
    'Copy link',
    'Copy link to this page',
    'Post to X',
    'Post to Bluesky',
    'Share with another app',
    'Copied',
  ])
    expect(menu).toContain(words)
  expect(menu).not.toMatch(/[ぁ-んァ-ヶ一-龠]/)
})

test('F03-AC17: Given slides that are not public, When the share menu is drawn, Then copying the embed code is not offered; for public slides it is, after the posts', () => {
  const without = shareMenu({ embedCode: null })
  expect(without).not.toContain('embed-code')
  expect(without).not.toContain('埋め込みコードをコピー')

  const code =
    '<iframe src="https://slide.example/embed/@owner/talk" title="A &quot;b&quot;"></iframe>'
  const menu = shareMenu({ embedCode: code })
  const field = tagWith(menu, 'id="embed-code"')
  expect(valueOf(field, 'value')).toBe(code)
  expect(field).toMatch(/\shidden\b/)
  // The code is text in the menu, never markup of it.
  expect(menu).not.toContain('<iframe')
  const button = tagWith(menu, 'data-viewer-copy="embed-code"')
  expect(button).toContain('data-viewer-copy')
  const order = [
    'Bluesky に投稿',
    '埋め込みコードをコピー',
    'ほかのアプリで共有',
  ].map((words) => menu.indexOf(words))
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(shareMenu({ embedCode: code }, 'en')).toContain('Copy embed code')
})

const actionsOf = (over: Partial<ViewerActionsView> = {}, lang: Lang = 'ja') =>
  String(viewerActions(view(over), lang, null)).replace(/<!--[\s\S]*?-->/gu, '')

test.each([
  ['ja', '原文を表示'],
  ['en', 'Show original'],
] as const)(
  'F50-AC41: Given the %s viewer, When actions render, Then the fullscreen menu receives the localized original language label',
  (lang, label) => {
    const reading = vi.spyOn(readingComponent, 'ViewerReading')
    try {
      actionsOf({}, lang)
      expect(reading.mock.calls[0]?.[0].originalLabel).toBe(label)
    } finally {
      reading.mockRestore()
    }
  },
)

test('the same public share controls render the same hydration ID on successive responses', () => {
  // The more menu is a server component without an explicit scope. Called as a
  // plain function, outside a page's render entry, it gets a random suffix; a
  // page renders it from its position, so only this direct call is masked.
  const positioned = (html: string) =>
    html.replace(/bf-s="MoreMenu_[a-z0-9]+"/g, 'bf-s="MoreMenu"')
  const first = actionsOf()
  expect(first).toContain('bf-s="ViewerShareMenu_viewer"')
  expect(positioned(actionsOf())).toBe(positioned(first))
})

test('F03-AC29: Given the author’s own page for the slides, When the actions are drawn, Then “edit” leads them, before full screen and share', () => {
  const actions = actionsOf({ editPath: '/my/slides/talk' })
  const edit = actions.indexOf('>編集する</a')
  expect(edit).toBeGreaterThan(-1)
  expect(edit).toBeLessThan(actions.indexOf('data-viewer-fullscreen'))
  expect(edit).toBeLessThan(actions.indexOf('共有</summary>'))
})

test('F03-AC30: Given the author’s page for the slides, When “edit” is drawn, Then it is a link to that page, in either language', () => {
  expect(actionsOf({ editPath: '/my/slides/talk' })).toMatch(
    /<a class="button-secondary" href="\/my\/slides\/talk"\s*>編集する<\/a/,
  )
  expect(actionsOf({ editPath: '/my/slides/talk' }, 'en')).toMatch(
    /href="\/my\/slides\/talk"\s*>Edit<\/a/,
  )
})

test.each(['none', 'can-follow', 'following', 'muted'] as const)(
  'F03-AC31 F03-AC32 F03-AC218: Given no page of the author’s (%s), When the actions are drawn, Then there is no “edit” and the actions are full screen, share and the rest',
  (controls) => {
    const actions = actionsOf({ controls, editPath: null })
    expect(actions).not.toContain('編集する')
    expect(
      actions.match(/<button\b[^>]*data-viewer-fullscreen="deck"/g),
    ).toHaveLength(1)
    expect(actions.match(/<summary\b/g)).toHaveLength(2)
  },
)

test.each([
  ['ja', '全画面'],
  ['en', 'Full screen'],
] as const)(
  'F49-AC8 F49-AC10: Given the %s viewer, When actions render, Then the full screen button has a localized name and no text',
  (lang, label) => {
    const html = withoutBfMarks(String(viewerActions(view(), lang, null)))
    const button = tagWith(html, 'data-viewer-fullscreen="deck"')
    expect(valueOf(button, 'aria-label')).toBe(label)
    expect(html.slice(html.indexOf(button) + button.length)).toMatch(
      /^\s*<\/button\s*>/,
    )
  },
)

test('F49-AC1 F49-AC9 F49-AC11: Given the author viewer, When rendered, Then the named icon follows full screen and precedes both menus', () => {
  const html = withoutBfMarks(actionsOf({ editPath: '/my/slides/talk' }))
  expect(html).toContain('data-reading=""')
  expect(html).toMatch(/<button[^>]*aria-label="縦読み"[^>]*>\s*<\/button>/)
  const order = [
    '>編集する</a',
    'data-viewer-fullscreen',
    'viewer-vertical-trigger',
    'action-menu share-menu',
    'action-menu more-menu',
  ].map((marker) => html.indexOf(marker))
  expect(order[0]).toBeGreaterThanOrEqual(0)
  expect(order).toEqual([...order].sort((a, b) => a - b))
})
test('F49-AC41: Given an author preview, When rendered, Then vertical reading is offered without sharing or reporting', () => {
  const html = withoutBfMarks(actionsOf({ preview: true }))
  expect(html).toContain('data-viewer-fullscreen')
  expect(html).toContain('viewer-vertical-trigger')
  expect(html).toContain('data-reading=""')
  expect(html).not.toContain('share-menu')
  expect(html).not.toContain('/reports/new')
})

test.each([
  ['F49-AC35', 'ja', '縦読み', 'ビューアーに戻る', '{n} ページ目'],
  [
    'F49-AC36 provisional',
    'en',
    'Vertical reading',
    'Back to the viewer',
    'Page {n}',
  ],
] as const)(
  '%s: Given the %s viewer, When actions render, Then reading controls use the localized labels and page title template',
  (_, lang, label, back, pageTitle) => {
    const html = actionsOf({}, lang)
    expect(
      valueOf(
        tagWith(html, 'class="button-secondary viewer-vertical-trigger"'),
        'aria-label',
      ),
    ).toBe(label)
    const header =
      html.match(
        /<header[^>]*class="reading-header"[^>]*>[\s\S]*?<\/header>/,
      )?.[0] ?? ''
    expect(
      valueOf(tagWith(header, 'class="reading-switch"'), 'aria-label'),
    ).toBe(lang === 'ja' ? '全画面' : 'Full screen')
    expect(valueOf(tagWith(header, 'class="reading-back"'), 'aria-label')).toBe(
      back,
    )
    expect(html).toContain(pageTitle)
  },
)

test.each(['ja', 'en'] as const)(
  'F49-AC52 F49-AC53 F49-AC54 F49-AC55 F49-AC56 F49-AC57 F49-AC58: Given the %s mobile viewer, When actions render, Then fullscreen receives localized menu and paging labels',
  (lang) => {
    const reading = vi.spyOn(readingComponent, 'ViewerReading')
    const html = withoutBfMarks(String(viewerActions(view(), lang, null)))
    const props = reading.mock.calls[0]?.[0]
    reading.mockRestore()
    expect(props).toMatchObject({
      menuLabel: lang === 'ja' ? 'メニュー' : 'Menu',
      menuBackLabel: lang === 'ja' ? 'ビューアーに戻る' : 'Back to the viewer',
      menuVerticalLabel:
        lang === 'ja' ? '縦読み表示に切り替える' : 'Switch to vertical reading',
      pagingShowLabel: lang === 'ja' ? 'ページングを表示する' : 'Show paging',
      pagingHideLabel: lang === 'ja' ? 'ページングを隠す' : 'Hide paging',
      previousLabel: lang === 'ja' ? '前のページ' : 'Previous page',
      nextLabel: lang === 'ja' ? '次のページ' : 'Next page',
    })
    expect(props).not.toHaveProperty('showControlsLabel')
    expect(html).not.toContain('class="fullscreen-header"')
    const screen = tagWith(html, 'class="fullscreen-screen"')
    expect(valueOf(screen, 'data-menu')).toBe('closed')
    expect(valueOf(screen, 'data-paging')).toBe('hidden')
    const button = tagWith(html, 'class="fullscreen-menu-button"')
    expect(valueOf(button, 'aria-haspopup')).toBe('menu')
    expect(valueOf(button, 'aria-expanded')).toBe('false')
    expect(valueOf(tagWith(html, 'class="fullscreen-menu"'), 'role')).toBe(
      'menu',
    )
    expect(tagWith(html, 'class="fullscreen-backdrop"')).toMatch(/\shidden\b/)
    expect(tagWith(html, 'class="fullscreen-turns"')).toMatch(/\shidden\b/)
    expect(html.match(/class="fullscreen-turn"/g)).toHaveLength(2)
  },
)
