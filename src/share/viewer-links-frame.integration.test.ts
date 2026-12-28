import { expect, test } from 'vitest'
import type { LinkRow } from './link-row'
import { viewerLinksFrame } from './viewer-links-frame'

const flat = (value: unknown) =>
  String(value).replace(/\s+/g, ' ').replace(/ >/g, '>').replace(/ </g, '<')
const outside = (kind: LinkRow['kind'], title: string): LinkRow => ({
  kind,
  to: 'site',
  href: 'https://notes.example/' + kind,
  title,
  under: 'notes.example',
  post: null,
})

test.each([
  ['ja', ['動画', '記事', 'イベント'], '関連リンク'],
  ['en', ['Video', 'Article', 'Event'], 'Related links'],
] as const)(
  'F27-AC93, F27-AC94: Given links of every kind, When they are shown in %s, Then each is a row with its sign, its title and its site, the kind is said only to who hears the page, “other” to nobody, and no heading is over them',
  async (lang, kinds, name) => {
    const html = flat(
      await viewerLinksFrame(
        [
          outside('video', 'One'),
          outside('article', 'Two'),
          outside('event', 'Three'),
          outside('other', 'Four'),
        ],
        lang,
      ),
    )
    expect(html).toContain(`aria-label="${name}"`)
    expect(html).not.toMatch(/<h\d/)
    const rows = html.split('<li>').slice(1)
    expect(
      rows.map((row) => /related-link-title">([^<]*)</.exec(row)?.[1]),
    ).toEqual(['One', 'Two', 'Three', 'Four'])
    for (const row of rows) {
      expect(row).toContain('<svg class="link-icon"')
      expect(row).toContain('<p class="related-link-under">notes.example</p>')
    }
    expect(
      rows.map(
        (row) => /class="visually-hidden">([^<]*?) ?<\/span>/.exec(row)?.[1],
      ),
    ).toEqual([...kinds, undefined])
    // The calendar of the event icon, not the chain of "other".
    expect(rows[2]).toContain('M3 8.5h14M7 2.5v4M13 2.5v4')
    expect(rows[3]).not.toContain('M3 8.5h14M7 2.5v4M13 2.5v4')
  },
)

test('F27-AC53, F45-AC61: Given one link out of the service and one to a page of it, When they are shown, Then only the first is asked about, and opens another tab only from the page of slides on another site', async () => {
  const links = [
    outside('article', 'Out'),
    { kind: 'article', to: 'page', href: '/link/a', title: 'In', under: null },
  ] as const
  const rows = async (isNewTab: boolean) =>
    flat(await viewerLinksFrame(links, 'ja', isNewTab)).split('</li>')
  const [out, inside] = await rows(false)
  expect(out).toContain('rel="noopener nofollow ugc" data-link-check=""')
  expect(out).not.toContain('target=')
  expect(inside).toContain('<a class="related-link" href="/link/a">')
  const [apart, here] = await rows(true)
  expect(apart).toContain(
    'target="_blank" rel="noopener noreferrer nofollow ugc" data-link-check=""',
  )
  expect(here).toContain('<a class="related-link" href="/link/a">')
})

test('F27-AC94: Given no link, When they are shown, Then there is nothing at all', () => {
  expect(String(viewerLinksFrame([], 'ja'))).toBe('')
})
