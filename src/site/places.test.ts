import { expect, test } from 'vitest'
import { deckPageBody, type DeckPageView } from '../decks/deck-page'
import type { DeckSlug } from '../decks/deck-id'
import type { Handle } from '../share/handle'
import { accountSettings } from './settings-pages'
import { settingsExportFrame } from './settings-export-frame'

const links = [
  { label: 'Published version (zip)', href: '/my/slides/talk/zip' },
]

const accountPage = async () =>
  String(
    await accountSettings(
      {
        login: 'owner',
        handle: 'owner',
        email: 'owner@example.com',
        devices: [],
        notice: 'none',
      },
      'ja',
    ),
  )

test('Given account settings, When drawn, Then no export frame appears there', async () => {
  const page = await accountPage()
  expect(page).not.toContain('id="export"')
  expect(page).not.toContain('<h1>データを書き出す</h1>')
  expect(page).not.toContain('<h2>データを書き出す</h2>')
})

test('Given links to export, When settings are drawn, Then the account links to the export frame before deletion is confirmed', async () => {
  const page = await accountPage()
  const account = page.indexOf('id="account"')
  const leave = page.indexOf('id="leave"')
  const link = page.indexOf('href="/settings/export"')
  expect(account).toBeGreaterThan(0)
  expect(leave).toBeGreaterThan(account)
  expect(link).toBeGreaterThan(leave)
  expect(page.indexOf('id="leave-confirm"')).toBeGreaterThan(link)
  const exported = String(
    await settingsExportFrame(
      { account: links, slides: [], page: 1, lastPage: 1 },
      'ja',
    ),
  )
  expect(exported.match(/id="export"/g)).toHaveLength(1)
  expect(exported).toContain(links[0]!.href)
})

const deck = (patch: Partial<DeckPageView> = {}): DeckPageView => ({
  slug: 'talk' as DeckSlug,
  handle: 'owner' as Handle,
  source: 'hosted',
  name: 'Talk',
  look: { colours: 'matcha', coverUrl: null },
  metadata: {
    description: '',
    notice: null,
    registeredTitle: false,
    original: { title: null, description: null },
    manual: { title: false, description: false },
  },
  shareUrl: null,
  deletionConfirm: 'talk',
  urlName: { renamable: true, notice: null },
  publication: {
    state: { publication: { kind: 'draft' }, revision: 0 },
    takedown: null,
    pointed: null,
    latest: null,
    result: null,
    delivery: true,
    now: 0,
  },
  links: { list: [], notice: null },
  events: [],
  shown: [],
  article: null,
  ...patch,
})
const slide = async (patch: Partial<DeckPageView>) =>
  String(await deckPageBody(deck(patch), null, 'ja'))

test('Given nothing to download, When the slide page is drawn, Then no download place appears', async () => {
  expect(await slide({})).not.toContain('data-deck-frame="downloads"')
})

test('Given links to download, When the slide page is drawn, Then the place sits below the slides and above deletion', async () => {
  const page = await slide({ downloads: links })
  const slides = page.indexOf('data-deck-frame="version"')
  const downloads = page.indexOf('data-deck-frame="downloads"')
  const deletion = page.indexOf('data-deck-frame="delete"')
  expect(slides).toBeGreaterThan(0)
  expect(deletion).toBeGreaterThan(downloads)
  expect(downloads).toBeGreaterThan(slides)
  expect(page.match(/data-deck-frame="downloads"/g)).toHaveLength(1)
})
