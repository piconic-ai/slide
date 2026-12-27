import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { SessionView } from '../site/session-view'
import { connectDraft, forgetDrafts } from './note-draft-client'
import type { OpenSheet } from './note-sheet-controller'

const sheet: OpenSheet = { kind: 'new', page: 3 }
const edited: OpenSheet = { kind: 'edit', page: 3, id: 'a', was: 'Memo' }
const signedIn = (login: string): SessionView => ({
  signedIn: true,
  login,
  handle: null,
  avatarUrl: null,
  unread: 0,
})
const settled = () => new Promise(setImmediate)

/** The storage of a tab, whose keys are its own properties, as in a browser. */
class Tab {
  getItem(key: string) {
    return Object.hasOwn(this, key) ? String(Reflect.get(this, key)) : null
  }
  setItem(key: string, value: string) {
    Reflect.set(this, key, value)
  }
  removeItem(key: string) {
    Reflect.deleteProperty(this, key)
  }
}
let told: PromiseWithResolvers<SessionView | null>
/** Another page is open in the tab, and the service has not said yet whose it is. */
function open() {
  told = Promise.withResolvers()
  vi.stubGlobal(
    'window',
    Object.assign(new EventTarget(), { slideSession: told.promise }),
  )
}
beforeEach(() => {
  vi.stubGlobal('sessionStorage', new Tab())
  open()
})
afterEach(() => vi.unstubAllGlobals())
const kept = () => Object.keys(sessionStorage)

/** The sheet of some slides on a page of its own, for whoever is signed in. */
async function page(session: SessionView | null, slides = '/talk') {
  open()
  const resume = vi.fn()
  const draft = connectDraft(slides, resume)
  told.resolve(session)
  await settled()
  return { ...draft, resume }
}

test('F48-AC111: Given a draft, When its reader opens the same slides again in the tab, Then they have it back, and other slides have their own', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A' })
  first.write({ sheet, text: 'A draft' })
  const other = await page(signedIn('mei'), '/other')
  expect(other.resume).not.toHaveBeenCalled()
  other.write({ sheet: edited, text: 'Changed' })
  const { resume } = await page(signedIn('mei'))
  expect(resume).toHaveBeenCalledExactlyOnceWith(sheet, 'A draft')
  const again = await page(signedIn('mei'), '/other')
  expect(again.resume).toHaveBeenCalledExactlyOnceWith(edited, 'Changed')
})

test('F48-AC111: Given a draft that was kept or given up, When the slides are opened again, Then there is none', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A draft' })
  first.write(null)
  expect(kept()).toEqual([])
  expect((await page(signedIn('mei'))).resume).not.toHaveBeenCalled()
})

test('F48-AC111: Given a draft of somebody else, When a guest or another reader opens the slides, Then it is not shown, and it is gone once the service names another one', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A draft' })
  for (const session of [{ signedIn: false } as const, null, signedIn('rin')]) {
    const { resume } = await page(session)
    expect(resume).not.toHaveBeenCalled()
    expect(kept()).toHaveLength(1)
  }
  // Mei is back from signing in: nobody else was here.
  forgetDrafts('mei')
  expect(kept()).toHaveLength(1)
  forgetDrafts('rin')
  expect(kept()).toEqual([])
})

test('F48-AC111: Given two drafts, and what is none, When the reader signs out, Then the drafts are gone, and nothing else', async () => {
  for (const slides of ['/talk', '/other'])
    (await page(signedIn('mei'), slides)).write({ sheet, text: 'A draft' })
  sessionStorage.setItem('scroll', '3')
  forgetDrafts()
  expect(kept()).toEqual(['scroll'])
})

test('F48-AC111: Given the service has not said yet who is there, When one writes, Then it is for the page alone, and once it is said for the tab, over an older draft', async () => {
  ;(await page(signedIn('mei'))).write({ sheet, text: 'Older' })
  open()
  const resume = vi.fn()
  const draft = connectDraft('/talk', resume)
  draft.write({ sheet, text: 'Newer' })
  expect(sessionStorage.getItem(kept()[0]!)).toContain('Older')
  told.resolve(signedIn('mei'))
  await settled()
  expect(resume).not.toHaveBeenCalled()
  expect((await page(signedIn('mei'))).resume).toHaveBeenCalledWith(
    sheet,
    'Newer',
  )
})

test('Given a page that is left, or that hears of the session late, When it is told, Then only the one that is there has the draft back', async () => {
  ;(await page(signedIn('mei'))).write({ sheet, text: 'A draft' })
  vi.stubGlobal('window', new EventTarget())
  const [left, late] = [vi.fn(), vi.fn()]
  connectDraft('/talk', left).dispose()
  connectDraft('/talk', late)
  window.dispatchEvent(
    new CustomEvent('slide-session-read', {
      detail: Promise.resolve(signedIn('mei')),
    }),
  )
  await settled()
  expect(left).not.toHaveBeenCalled()
  expect(late).toHaveBeenCalledOnce()
})

test.each([
  ['no JSON', '{'],
  ['nothing', 'null'],
  ['no reader', { sheet, text: 'A draft' }],
  ['no text', { of: 'mei', sheet }],
  ['no sheet', { of: 'mei', text: 'A draft' }],
  ['a sheet that is away', { of: 'mei', sheet: { kind: 'away' }, text: 'A' }],
  [
    'a note without an ID',
    { of: 'mei', sheet: { ...edited, id: undefined }, text: 'A' },
  ],
  ['a page in words', { of: 'mei', sheet: { ...sheet, page: '3' }, text: 'A' }],
])(
  'Given a tab that holds %s, When the slides are opened, Then there is no draft',
  async (_, held) => {
    sessionStorage.setItem(
      'note-draft:/talk',
      typeof held === 'string' ? held : JSON.stringify(held),
    )
    const { resume } = await page(signedIn('mei'))
    expect(resume).not.toHaveBeenCalled()
  },
)

test('Given a tab that keeps nothing, When one writes and signs out, Then nothing breaks', async () => {
  const refuse = () => {
    throw new Error('denied')
  }
  vi.stubGlobal('sessionStorage', {
    getItem: refuse,
    setItem: refuse,
    removeItem: refuse,
  })
  const { write, resume } = await page(signedIn('mei'))
  write({ sheet, text: 'A draft' })
  write(null)
  forgetDrafts()
  expect(resume).not.toHaveBeenCalled()
})
