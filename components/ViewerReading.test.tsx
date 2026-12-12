import { expect, test, vi } from 'vitest'
import { createRoot } from '@barefootjs/client'
import { ViewerReading as ReadingSource } from './ViewerReading'
import { ViewerReading } from '@/components/ViewerReading'
import { withoutBfMarks } from '../src/site/test-bf-marks'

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
            showControlsLabel: 'Show',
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
      if (preview) {
        expect(tag).toContain('name="reading-frame-1"')
        expect(tag).toContain('data-launch-page="1"')
        expect(tag).not.toContain(' src=')
      } else {
        expect(tag).toContain('src="https://deck.example/#1"')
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
          showControlsLabel: 'Reveal controls',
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
          showControlsLabel: 'Reveal controls',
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

test('F49-AC5 F49-AC6 F49-AC7 F49-AC25 F49-AC45: Given a viewer, When rendered, Then both headers expose their navigation labels and fullscreen has no turn buttons', () => {
  const html = withoutBfMarks(
    String(
      ViewerReading({
        label: '縦読み',
        fullscreenLabel: '全画面',
        showControlsLabel: 'Reveal controls',
        backLabel: 'ビューアーに戻る',
        title: 'Talk',
        pageTitle: '{n} ページ目',
      }),
    ),
  )
  expect(html).toMatch(/class="fullscreen-screen"[^>]*hidden/)
  const fullscreen = html.split('class="fullscreen-screen"')[1] ?? ''
  const header = fullscreen.match(
    /<header\b[^>]*class="fullscreen-header"[^>]*>/,
  )?.[0]
  expect(header).toBeDefined()
  expect(header).not.toMatch(/\shidden(?:[\s=>])/)
  const toggle = fullscreen.match(
    /<button\b[^>]*class="fullscreen-controls-toggle"[^>]*>[\s\S]*?<\/button>/,
  )?.[0]
  expect(toggle).toContain('aria-label="Reveal controls"')
  expect(toggle?.match(/<circle\b/g) ?? []).toHaveLength(3)
  expect(html).not.toMatch(/class="[^"]*\bfullscreen-turns\b/)
  expect(html).not.toMatch(/<button\b[^>]*class="[^"]*\bfullscreen-turn\b/)
  const headers = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/g) ?? []
  expect(
    headers.map((header) =>
      Array.from(header.matchAll(/aria-label="([^"]+)"/g), (match) => match[1]),
    ),
  ).toEqual([
    ['ビューアーに戻る', '全画面'],
    ['ビューアーに戻る', '縦読み'],
  ])
})
