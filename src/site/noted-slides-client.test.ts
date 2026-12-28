import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  forgetNoted,
  isNoted,
  learnNoted,
  NOTED_SLIDES,
  rememberNoted,
} from './noted-slides-client'

const storage = () => {
  const kept = new Map<string, string>()
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  }
}
const signIn = (login: string | null) =>
  localStorage.setItem(
    'slide:session',
    JSON.stringify(login ? { signedIn: true, login } : { signedIn: false }),
  )
const answering = (...answers: (unknown[] | number)[]) => {
  const fetched = vi.fn(async (_url: string) => {
    const answer = answers.shift()
    return typeof answer === 'number'
      ? new Response(null, { status: answer })
      : Response.json({ slides: answer })
  })
  vi.stubGlobal('fetch', fetched)
  return fetched
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', storage())
  vi.stubGlobal('sessionStorage', storage())
  vi.stubGlobal('location', { href: 'https://slide.example/' })
  signIn('mei')
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('F53-AC4: Given a reader with notes on some slides, When a list asks, Then it knows them by any address of theirs, and no others', async () => {
  const other = '/@speaker/slides.example.org/talk?id=1'
  const fetched = answering(['/@speaker/talk', other])
  await learnNoted()
  expect(fetched).toHaveBeenCalledExactlyOnceWith('/api/sticky-notes/slides', {
    credentials: 'same-origin',
    // Told in the request, so that the answer need not say it (F53-AC12).
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-store' },
  })
  for (const noted of [
    '/@speaker/talk',
    'https://slide.example/@speaker/talk/3',
    other,
  ])
    expect(isNoted(noted)).toBe(true)
  for (const not of ['/@speaker/talk-2', '/@speaker/slides.example.org/talk'])
    expect(isNoted(not)).toBe(false)
})

test('F53-AC11: Given slides that were opened from a list, When the first note is stuck on them and later deleted, Then the list knows both when one is back', async () => {
  answering([])
  await learnNoted()
  rememberNoted('/@speaker/talk/3', true)
  rememberNoted('/@speaker/talk/4', true)
  expect(isNoted('/@speaker/talk')).toBe(true)
  rememberNoted('/@speaker/talk', false)
  expect(isNoted('/@speaker/talk')).toBe(false)
})

test('Given what was asked a moment ago, When a list asks again, Then the service is spared for ten minutes, also where it did not answer, and not when only the page of some slides told of theirs', async () => {
  const fetched = answering(503, ['/@speaker/talk'])
  rememberNoted('/@speaker/other', true)
  await learnNoted()
  await learnNoted()
  expect(fetched).toHaveBeenCalledOnce()
  expect(isNoted('/@speaker/other')).toBe(true)
  vi.advanceTimersByTime(10 * 60 * 1000)
  await learnNoted()
  expect(fetched).toHaveBeenCalledTimes(2)
  expect(isNoted('/@speaker/talk')).toBe(true)
})

test('F53-AC13: Given the slides of one reader, When nobody or somebody else is signed in, Then nothing is known of them', async () => {
  const fetched = answering(['/@speaker/talk'], [])
  await learnNoted()
  signIn('rin')
  expect(isNoted('/@speaker/talk')).toBe(false)
  await learnNoted()
  expect(fetched).toHaveBeenCalledTimes(2)
  signIn(null)
  rememberNoted('/@speaker/talk', true)
  await learnNoted()
  expect(isNoted('/@speaker/talk')).toBe(false)
  expect(fetched).toHaveBeenCalledTimes(2)
  forgetNoted()
  expect(sessionStorage.getItem(NOTED_SLIDES)).toBeNull()
})

test('Given an account that changes while the service is asked, When the answer comes, Then it is not kept for the new one', async () => {
  const late = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', () => late.promise)
  const asked = learnNoted()
  signIn('rin')
  late.resolve(Response.json({ slides: ['/@speaker/talk'] }))
  await asked
  expect(isNoted('/@speaker/talk')).toBe(false)
})

test('Given a tab that can keep nothing, When any of it is done, Then nothing is known and nothing breaks', async () => {
  const refuse = () => {
    throw new Error('denied')
  }
  vi.stubGlobal('sessionStorage', {
    getItem: refuse,
    setItem: refuse,
    removeItem: refuse,
  })
  const fetched = answering(['/@speaker/talk'])
  await learnNoted()
  rememberNoted('/@speaker/talk', true)
  forgetNoted()
  expect(isNoted('/@speaker/talk')).toBe(false)
  expect(fetched).not.toHaveBeenCalled()
})

test('F53-AC13: Given a session that ended elsewhere, When a list asks, Then what the tab knew is gone, but not what it knows of somebody who signed in meanwhile', async () => {
  const fetched = answering(['/@speaker/talk'], 401)
  await learnNoted()
  vi.advanceTimersByTime(10 * 60 * 1000)
  await learnNoted()
  expect(sessionStorage.getItem(NOTED_SLIDES)).not.toContain('/@speaker')
  // Every cover that is pointed at would ask again.
  await learnNoted()
  expect(fetched).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(10 * 60 * 1000)
  const late = Promise.withResolvers<Response>()
  fetched.mockReturnValueOnce(late.promise)
  const asked = learnNoted()
  signIn('rin')
  rememberNoted('/@speaker/other', true)
  late.resolve(new Response(null, { status: 401 }))
  await asked
  expect(isNoted('/@speaker/other')).toBe(true)
})

const whole = { of: 'mei', at: Date.now(), slides: ['/@speaker/talk'] }
test.each([
  ['no JSON', '{'],
  ['nothing of it', '{}'],
  ['another kind of thing', '3'],
  ['words in place of the slides', { ...whole, slides: '/@speaker/talk-2' }],
  ['no time', { ...whole, at: undefined }],
  ['slides without an address', { ...whole, slides: ['/@speaker/talk', 3] }],
  ['those of nobody', { ...whole, of: null }],
])(
  'Given a tab that holds %s, When a slide is looked for, Then nothing is known, and the service is asked',
  async (_, held) => {
    sessionStorage.setItem(
      NOTED_SLIDES,
      typeof held === 'string' ? held : JSON.stringify(held),
    )
    expect(isNoted('/@speaker/talk')).toBe(false)
    signIn(null)
    expect(isNoted('/@speaker/talk')).toBe(false)
    signIn('mei')
    const fetched = answering(['/@speaker/talk'])
    await learnNoted()
    expect(fetched).toHaveBeenCalledOnce()
    expect(isNoted('/@speaker/talk')).toBe(true)
  },
)

test('Given an answer that is no list of slides, When it comes, Then it is not kept', async () => {
  answering([1])
  await learnNoted()
  expect(JSON.parse(sessionStorage.getItem(NOTED_SLIDES)!).slides).toEqual([])
})

test('F48-AC157: Given notes that are put away on this device, When a cover is pressed, Then the slides make no room for them, but where the page has no menu to bring them out', async () => {
  const listed = '/view/slides.example.org/talk'
  answering(['/@speaker/talk', listed])
  await learnNoted()
  localStorage.setItem('notes-away', '')
  expect(isNoted('/@speaker/talk/3')).toBe(false)
  expect(isNoted(listed)).toBe(true)
  // Unless it leads to the notes, which come out for it (F54-AC5).
  expect(isNoted('/@speaker/talk/3#notes')).toBe(true)
  localStorage.removeItem('notes-away')
  expect(isNoted('/@speaker/talk/3')).toBe(true)
})
