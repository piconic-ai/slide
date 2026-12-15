import { expect, test, vi } from 'vitest'
import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { ViewerReading as ReadingSource } from './ViewerReading'
import { ViewerReading } from '@/components/ViewerReading'
import { withoutBfMarks } from '../src/site/test-bf-marks'

const labels = {
  translationExpected: false,
  originalLabel: '原文を表示',
  menuLabel: 'メニュー',
  menuBackLabel: 'ビューアーに戻る',
  menuVerticalLabel: '縦読み表示に切り替える',
  pagingShowLabel: 'ページングを表示する',
  pagingHideLabel: 'ページングを隠す',
  previousLabel: '前のページ',
  nextLabel: '次のページ',
}

const sources = vi.hoisted(() => [] as string[])
vi.mock('@barefootjs/client', async (original) => {
  const client = await original<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: () => {},
    createSignal: <T,>(value: T) =>
      client.createSignal(Array.isArray(value) ? [...sources] : value),
  }
})

function elements(node: unknown): JSXNode[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement(node)) return []
  return [node, ...elements(node.children)]
}

test('F50-AC79: Given a reused reading frame, When the ref navigates past about:blank, Then only the first slide load starts the new CSS deadline', () => {
  const src = 'https://deck.example/#1'
  sources.push(src)
  try {
    createRoot((dispose) => {
      try {
        const tree = ReadingSource({
          ...labels,
          translationExpected: true,
          label: 'Read',
          fullscreenLabel: 'Full screen',
          pageTitle: 'Page {n}',
          backLabel: 'Back',
          title: 'Talk',
        })
        const iframe = elements(tree).find((node) => node.tag === 'iframe')
        if (!iframe) throw new Error('Missing reading frame')
        const started = 'data-reading-hold-started'
        const attributes = new Map([
          ['src', 'https://deck.example/#2'],
          [started, ''],
        ])
        const frame = Object.assign(new EventTarget(), {
          tagName: 'IFRAME',
          contentDocument: { URL: 'about:blank' } as { URL: string } | null,
          getAttribute: (name: string) => attributes.get(name),
          hasAttribute: (name: string) => attributes.has(name),
          setAttribute: (name: string, value: string) =>
            attributes.set(name, value),
          removeAttribute: (name: string) => attributes.delete(name),
        })
        iframe.props.ref(frame)
        expect(attributes.get('src')).toBe(src)
        expect(attributes.has('data-translation-hold')).toBe(true)
        expect(attributes.has(started)).toBe(false)
        frame.dispatchEvent(new Event('load'))
        expect(attributes.has(started)).toBe(false)
        frame.contentDocument = null
        frame.dispatchEvent(new Event('load'))
        expect(attributes.has(started)).toBe(true)
        attributes.delete(started)
        frame.dispatchEvent(new Event('load'))
        expect(attributes.has(started)).toBe(false)
      } finally {
        dispose()
      }
    })
  } finally {
    sources.length = 0
  }
})

test.each([true, false])(
  'F49-AC47: Given preview launch %s, When page sources are available, Then the frame uses the matching navigation attributes',
  (preview) => {
    sources.push('https://deck.example/#1')
    try {
      const html = createRoot((dispose) => {
        const output = String(
          ReadingSource({
            label: 'Read',
            fullscreenLabel: 'Full screen',
            ...labels,
            pageTitle: 'Page {n}',
            backLabel: 'Back',
            title: 'Talk',
            ...(preview && {
              previewLaunch: {
                mintPath: '/mint',
                deploymentId: 'version',
                action: 'https://deck.example/_preview/launch',
              },
            }),
          }),
        )
        dispose()
        return output
      })
      const tag = html.match(/<iframe\b[^>]*>/)?.[0]
      expect(tag).toContain('reading-frame')
      // The page address is given once the frame exists (loadReadingFrame),
      // never through the markup, which would load the page a second time.
      expect(tag).not.toContain(' src=')
      if (preview) {
        expect(tag).toContain('name="reading-frame-1"')
        expect(tag).toContain('data-launch-page="1"')
      } else {
        expect(tag).not.toMatch(/ (?:name|data-launch-page)=/)
      }
    } finally {
      sources.length = 0
    }
  },
)

test.each([false, true])(
  'F49-AC3 F49-AC17 F49-AC47: Given a new viewer with preview %s, When rendered, Then the reading screen is hidden with a title, back button and empty pages',
  (preview) => {
    const html = withoutBfMarks(
      String(
        ViewerReading({
          ...(preview && {
            previewLaunch: {
              mintPath: '/mint',
              deploymentId: 'version',
              action: 'https://deck.example/_preview/launch',
            },
          }),
          label: '縦読み',
          fullscreenLabel: '全画面',
          ...labels,
          backLabel: 'ビューアーに戻る',
          title: 'Talk',
          pageTitle: '{n} ページ目',
        }),
      ),
    )
    expect(html).toMatch(/<div[^>]*class="reading-screen"[^>]*hidden/)
    expect(html).toContain('aria-label="ビューアーに戻る"')
    expect(html).toMatch(/class="reading-title"[^>]*>Talk</)
    expect(html).toContain('data-reading-pages')
    expect(html).not.toContain('<iframe')
  },
)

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
  '%s: Given the %s reading labels, When the component renders, Then both buttons have their localized accessible names',
  (_, _lang, label, backLabel, pageTitle) => {
    const html = withoutBfMarks(
      String(
        ViewerReading({
          label,
          fullscreenLabel: _lang === 'ja' ? '全画面' : 'Full screen',
          ...labels,
          backLabel,
          pageTitle,
          title: 'Talk',
        }),
      ),
    )
    const buttons = html.match(/<button\b[^>]*>/g) ?? []
    expect(
      buttons.find((tag) => tag.includes('viewer-vertical-trigger')),
    ).toContain(`aria-label="${label}"`)
    expect(buttons.find((tag) => tag.includes('reading-back'))).toContain(
      `aria-label="${backLabel}"`,
    )
  },
)

test.each([
  ['ja', labels],
  [
    'en',
    {
      menuLabel: 'Menu',
      translationExpected: false,
      originalLabel: 'Show original',
      menuBackLabel: 'Back to the viewer',
      menuVerticalLabel: 'Switch to vertical reading',
      pagingShowLabel: 'Show paging',
      pagingHideLabel: 'Hide paging',
      previousLabel: 'Previous page',
      nextLabel: 'Next page',
    },
  ],
] as const)(
  'F49-AC52 F49-AC53 F49-AC54 F49-AC55 F49-AC56 F49-AC57 F49-AC58: Given %s labels, When rendered, Then the fullscreen menu and paging start closed with localized controls',
  (_, localized) => {
    const html = withoutBfMarks(
      String(
        ViewerReading({
          ...localized,
          label: 'Read',
          fullscreenLabel: 'Full screen',
          backLabel: 'Back',
          title: 'Talk',
          pageTitle: 'Page {n}',
        }),
      ),
    )
    expect(html).toMatch(/class="fullscreen-screen"[^>]*hidden/)
    expect(html).not.toMatch(/fullscreen-header|fullscreen-controls-toggle/)
    const button = html.match(
      /<button\b[^>]*class="fullscreen-menu-button"[^>]*>/,
    )?.[0]
    expect(button).toContain(`aria-label="${localized.menuLabel}"`)
    expect(button).toContain('aria-haspopup="menu"')
    expect(button).toContain('aria-expanded="false"')
    const menu = html.match(
      /<div\b([^>]*class="fullscreen-menu"[^>]*)>([\s\S]*?)<\/div>/,
    )
    expect(menu?.[1]).toContain('role="menu"')
    expect(menu?.[1]).toMatch(/\shidden\b/)
    expect(
      Array.from(
        (menu?.[2] ?? '').matchAll(
          /<button\b[^>]*role="menuitem"[^>]*>([^<]*)<\/button>/g,
        ),
        (match) => match[1],
      ),
    ).toEqual([
      localized.menuBackLabel,
      localized.menuVerticalLabel,
      localized.pagingShowLabel,
      localized.originalLabel,
    ])
    const turns = html.match(
      /<div\b([^>]*class="fullscreen-turns"[^>]*)>([\s\S]*?)<\/div>/,
    )
    expect(turns?.[1]).toMatch(/\shidden\b/)
    expect(
      Array.from(
        (turns?.[2] ?? '').matchAll(/<button\b[^>]*aria-label="([^"]+)"/g),
        (match) => match[1],
      ),
    ).toEqual([localized.previousLabel, localized.nextLabel])
  },
)

test('F50-AC41: Given an untranslated page, When the fullscreen menu renders, Then the original language item is hidden', () => {
  const html = withoutBfMarks(
    String(
      ViewerReading({
        ...labels,
        label: '縦読み',
        fullscreenLabel: '全画面',
        backLabel: 'ビューアーに戻る',
        title: 'Talk',
        pageTitle: '{n} ページ目',
      }),
    ),
  )
  expect(html).toMatch(
    /<button\b(?=[^>]*role="menuitem")(?=[^>]*\shidden\b)[^>]*>原文を表示<\/button>/,
  )
})
