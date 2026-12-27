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
const remember = (session: SessionView) =>
  localStorage.setItem('slide:session', JSON.stringify(session))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1000 })
  vi.stubGlobal('sessionStorage', new Tab())
  vi.stubGlobal('localStorage', new Tab())
  open()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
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

test('F48-AC111: Given a draft, and a service that has not said yet who is there, When one writes something else, Then that is what is had back, whether the service answers or not', async () => {
  remember(signedIn('mei'))
  for (const answer of [signedIn('mei'), null]) {
    ;(await page(signedIn('mei'))).write({ sheet, text: 'Older' })
    open()
    const resume = vi.fn()
    connectDraft('/talk', resume).write({ sheet, text: 'Newer' })
    told.resolve(answer)
    await settled()
    expect(resume).not.toHaveBeenCalled()
    const back = await page(signedIn('mei'))
    expect(back.resume).toHaveBeenCalledExactlyOnceWith(sheet, 'Newer')
    back.write(null)
  }
})

test('F48-AC111: Given a draft, and a service that has not said yet who is there, When one writes something else and gives it up, Then neither is had back, but the draft is for a sheet that nobody wrote on', async () => {
  remember(signedIn('mei'))
  for (const [writes, isBack] of [
    [[{ sheet, text: 'Newer' }, null], false],
    // Back from signing in: the sheet is out by itself.
    [[null], true],
  ] as const) {
    ;(await page(signedIn('mei'))).write({ sheet, text: 'Older' })
    open()
    const resume = vi.fn()
    const draft = connectDraft('/talk', resume)
    for (const one of writes) draft.write(one)
    told.resolve(signedIn('mei'))
    await settled()
    expect(resume).toHaveBeenCalledTimes(isBack ? 1 : 0)
    expect(kept()).toHaveLength(isBack ? 1 : 0)
  }
})

test('F48-AC111: Given a browser that remembers another reader, When one writes before the service has said who is there, Then what was written is of the one it names', async () => {
  remember(signedIn('mei'))
  connectDraft('/talk', vi.fn()).write({ sheet, text: 'Of Rin' })
  told.resolve(signedIn('rin'))
  await settled()
  expect((await page(signedIn('mei'))).resume).not.toHaveBeenCalled()
  expect((await page(signedIn('rin'))).resume).toHaveBeenCalledOnce()
})

test('F48-AC111: Given a draft in one tab, When its reader signs out in another and in again, Then it is not had back, unlike what is written from then on', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A draft' })
  const here = sessionStorage
  vi.stubGlobal('sessionStorage', new Tab())
  vi.setSystemTime(2000)
  forgetDrafts()
  vi.stubGlobal('sessionStorage', here)
  vi.setSystemTime(3000)
  const again = await page(signedIn('mei'))
  expect(again.resume).not.toHaveBeenCalled()
  again.write({ sheet, text: 'Another' })
  expect((await page(signedIn('mei'))).resume).toHaveBeenCalledWith(
    sheet,
    'Another',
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

const whole = { of: 'mei', at: 1000, sheet, text: 'A draft' }
test.each([
  ['no JSON', '{'],
  ['nothing', 'null'],
  ['no reader', { ...whole, of: undefined }],
  ['no text', { ...whole, text: undefined }],
  ['no sheet', { ...whole, sheet: undefined }],
  ['no time', { ...whole, at: undefined }],
  ['a sheet that is away', { ...whole, sheet: { kind: 'away' } }],
  ['a note without an ID', { ...whole, sheet: { ...edited, id: undefined } }],
  ['a page in words', { ...whole, sheet: { ...sheet, page: '3' } }],
  ['a page that is none', { ...whole, sheet: { ...sheet, page: 0 } }],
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
