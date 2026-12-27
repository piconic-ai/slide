import { expect, test } from 'vitest'
import { downloadFrame } from '../decks/download-frame'
import { jsx } from 'hono/jsx/jsx-runtime'
import { DownloadLinks } from '@/components/DownloadLinks'
import type { DownloadLink } from './download-links'
import { settingsBody } from './settings-pages'
import { settingsExportFrame } from './settings-export-frame'

const zip = { label: 'Published version (zip)', href: '/my/slides/talk/zip' }
const info = { label: 'Slide information (JSON)', href: '/my/slides/talk/info' }

test('Given no links, When the list is drawn, Then nothing is drawn', () => {
  const links: DownloadLink[] = []
  expect(links.length ? jsx(DownloadLinks, { links }) : '').toBe('')
})

test('Given links, When drawn, Then each is a download link in a list, in order', async () => {
  const out = String(await jsx(DownloadLinks, { links: [zip, info] }))
  expect(out.match(/<a /g)).toHaveLength(2)
  expect(out.match(/ data-bf-router="false"/g)).toHaveLength(2)
  expect(out).not.toMatch(/ download(?:=|>)/)
  expect(out.indexOf(zip.href)).toBeLessThan(out.indexOf(info.href))
  expect(out).toContain('class="download-links"')
})

test('Given a label and a path with markup, When drawn, Then they are escaped', async () => {
  const out = String(
    await jsx(DownloadLinks, {
      links: [{ label: '<img src=x onerror=1>', href: '"><script>1</script>' }],
    }),
  )
  expect(out).not.toContain('<img')
  expect(out).not.toContain('<script>')
})

test.each(['ja', 'en'] as const)(
  'Given no links, When the places are drawn in %s, Then neither shows a download list',
  async (lang) => {
    expect(downloadFrame([], null, lang)).toBe('')
    const frame = String(
      await settingsExportFrame(
        { account: [], slides: [], page: 1, lastPage: 1 },
        lang,
      ),
    )
    expect(frame).not.toContain('class="download-links"')
    expect(frame).not.toContain('data-bf-router="false"')
  },
)

test.each([
  ['ja', 'ダウンロード', 'データを書き出す', 'アカウント', 'スライド'],
  ['en', 'Download', 'Export your data', 'Account', 'Slides'],
] as const)(
  'Given links, When the places are drawn in %s, Then each has its heading and the links',
  async (lang, deckHeading, settingsHeading, account, slides) => {
    const deck = String(await downloadFrame([zip], null, lang))
    expect(deck).toContain(`<h2 class="edit-item-name">${deckHeading}</h2>`)
    expect(deck).toContain(zip.href)
    const settings = String(
      await settingsBody(
        'export',
        lang,
        settingsExportFrame(
          { account: [zip, info], slides: [], page: 1, lastPage: 1 },
          lang,
        ),
      ),
    )
    expect(settings).toContain('<h1>' + settingsHeading + '</h1>')
    expect(settings).toContain('<h2>' + account + '</h2>')
    expect(settings).toContain('<h2>' + slides + '</h2>')
    expect(settings).toContain(info.href)
  },
)
