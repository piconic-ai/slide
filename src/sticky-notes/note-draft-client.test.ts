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
const whole = { of: 'mei', at: 1000, sheet, text: 'A draft' }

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

/** The sheet of some slides on a page that was made for one, and who the service says is there. */
async function page(
  session: SessionView | null,
  slides = '/talk',
  reader = session?.signedIn ? session.login : 'mei',
) {
  open()
  const show = { resume: vi.fn(), clear: vi.fn() }
  const draft = connectDraft(slides, reader, show)
  told.resolve(session)
  await settled()
  return { ...draft, show }
}

test('F48-AC111: Given a draft, When its reader opens the same slides again in the tab, Then they have it back, and other slides have their own', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A' })
  first.write({ sheet, text: 'A draft' })
  const other = await page(signedIn('mei'), '/other')
  expect(other.show.resume).not.toHaveBeenCalled()
  other.write({ sheet: edited, text: 'Changed' })
  const { show } = await page(signedIn('mei'))
  expect(show.resume).toHaveBeenCalledExactlyOnceWith(sheet, 'A draft')
  const again = await page(signedIn('mei'), '/other')
  expect(again.show.resume).toHaveBeenCalledExactlyOnceWith(edited, 'Changed')
})

test('F48-AC111: Given a draft that was kept or given up, When the slides are opened again, Then there is none', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A draft' })
  first.write(null)
  expect(kept()).toEqual([])
  expect((await page(signedIn('mei'))).show.resume).not.toHaveBeenCalled()
})

test('F48-AC111: Given a draft of somebody else, When a guest or another reader opens the slides, Then it is not shown, and it is gone once the service names another one', async () => {
  const first = await page(signedIn('mei'))
  first.write({ sheet, text: 'A draft' })
  for (const session of [{ signedIn: false } as const, null, signedIn('rin')]) {
    const { show } = await page(session)
    expect(show.resume).not.toHaveBeenCalled()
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
  for (const answer of [signedIn('mei'), null]) {
    ;(await page(signedIn('mei'))).write({ sheet, text: 'Older' })
    open()
    const show = { resume: vi.fn(), clear: vi.fn() }
    connectDraft('/talk', 'mei', show).write({ sheet, text: 'Newer' })
    told.resolve(answer)
    await settled()
    expect(show.resume).not.toHaveBeenCalled()
    const back = await page(signedIn('mei'))
    expect(back.show.resume).toHaveBeenCalledExactlyOnceWith(sheet, 'Newer')
    back.write(null)
  }
})

test('F48-AC111: Given a draft, and a service that has not said yet who is there, When one writes something else and gives it up, Then neither is had back, but the draft is for a sheet that nobody wrote on', async () => {
  for (const [writes, isBack] of [
    [[{ sheet, text: 'Newer' }, null], false],
    // Back from signing in: the sheet is out by itself.
    [[null], true],
  ] as const) {
    ;(await page(signedIn('mei'))).write({ sheet, text: 'Older' })
    open()
    const show = { resume: vi.fn(), clear: vi.fn() }
    const draft = connectDraft('/talk', 'mei', show)
    for (const one of writes) draft.write(one)
    told.resolve(signedIn('mei'))
    await settled()
    expect(show.resume).toHaveBeenCalledTimes(isBack ? 1 : 0)
    expect(kept()).toHaveLength(isBack ? 1 : 0)
  }
})

test('F48-AC111: Given a page that was made for Mei, When the service says that Rin is there, Then what was written is off the page, is not kept as something of hers, and neither is what comes after', async () => {
  open()
  const show = { resume: vi.fn(), clear: vi.fn() }
  const draft = connectDraft('/talk', 'mei', show)
  draft.write({ sheet: edited, text: 'Memo of Mei' })
  told.resolve(signedIn('rin'))
  await settled()
  expect(show.clear).toHaveBeenCalledOnce()
  draft.write({ sheet, text: 'More' })
  // The menu of the account clears the tab of the others.
  forgetDrafts('rin')
  expect(kept()).toEqual([])
  expect((await page(signedIn('rin'))).show.resume).not.toHaveBeenCalled()
})

/** The browser remembers who was told to be there last, in all its tabs. */
const remember = (login: string) =>
  localStorage.setItem('slide:session', JSON.stringify(signedIn(login)))
const changed = (key: string) =>
  window.dispatchEvent(Object.assign(new Event('storage'), { key }))

test('F48-AC111: Given a page on which one writes, When they sign out in another tab, or somebody else signs in there, Then what was written is off the page and out of the tab, and nothing more is kept of it', async () => {
  for (const leave of [
    () => {
      localStorage.setItem('slide:left', '2000')
      changed('slide:left')
    },
    () => {
      remember('rin')
      changed('slide:session')
    },
  ]) {
    remember('mei')
    localStorage.removeItem('slide:left')
    const { write, show, dispose } = await page(signedIn('mei'))
    write({ sheet, text: 'A draft' })
    changed('slide:session')
    changed('notes-away')
    expect(show.clear).not.toHaveBeenCalled()
    leave()
    leave()
    expect(show.clear).toHaveBeenCalledOnce()
    expect(kept()).toEqual([])
    write({ sheet, text: 'More' })
    expect(kept()).toEqual([])
    dispose()
  }
})

test('F48-AC111: Given a page that the browser kept, When its reader comes back to it, Then what was written is there, but not after they signed out', async () => {
  const { write, show } = await page(signedIn('mei'))
  const first = window
  const back = (persisted: boolean) =>
    first.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }))
  write({ sheet, text: 'A draft' })
  back(true)
  expect(show.clear).not.toHaveBeenCalled()
  vi.setSystemTime(2000)
  forgetDrafts()
  back(false)
  expect(show.clear).not.toHaveBeenCalled()
  // Somebody is there again, and writes for other slides before the way back.
  sessionStorage.setItem('note-draft:/old', JSON.stringify(whole))
  vi.setSystemTime(3000)
  const other = await page(signedIn('rin'), '/other')
  other.write({ sheet, text: 'Another' })
  back(true)
  expect(show.clear).toHaveBeenCalledOnce()
  expect(kept()).toEqual(['note-draft:/other'])
})

test('F48-AC139: Given a draft that could not be shown, When it is asked for once more, Then it is there, until one has it or writes anew', async () => {
  ;(await page(signedIn('mei'))).write({ sheet, text: 'A draft' })
  const { resume, write, show } = await page(signedIn('mei'))
  resume()
  expect(show.resume).toHaveBeenCalledTimes(2)
  write({ sheet, text: 'A draft' })
  resume()
  expect(show.resume).toHaveBeenCalledTimes(2)
  // Nor to one of whom the service has said nothing.
  const silent = await page(null)
  silent.resume()
  expect(silent.show.resume).not.toHaveBeenCalled()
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
  expect(again.show.resume).not.toHaveBeenCalled()
  again.write({ sheet, text: 'Another' })
  expect((await page(signedIn('mei'))).show.resume).toHaveBeenCalledWith(
    sheet,
    'Another',
  )
})

test('Given a page that is left, or that hears of the session late, When it is told, Then only the one that is there has the draft back', async () => {
  ;(await page(signedIn('mei'))).write({ sheet, text: 'A draft' })
  vi.stubGlobal('window', new EventTarget())
  const [left, late] = [vi.fn(), vi.fn()]
  connectDraft('/talk', 'mei', { resume: left, clear: left }).dispose()
  connectDraft('/talk', 'mei', { resume: late, clear: vi.fn() })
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
    const { show } = await page(signedIn('mei'))
    expect(show.resume).not.toHaveBeenCalled()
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
  const { write, show } = await page(signedIn('mei'))
  write({ sheet, text: 'A draft' })
  write(null)
  forgetDrafts()
  expect(show.resume).not.toHaveBeenCalled()
})
