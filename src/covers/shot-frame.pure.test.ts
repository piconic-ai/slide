import { expect, test } from 'vitest'
import {
  frameAction,
  frameQuestion,
  frameTotal,
  nextFrameState,
  shotFrame,
} from './shot-frame'
import { parsePageFile } from './shot'

const viewer = 'https://viewer.example'
const origin = 'https://deck.example'
const deploymentId = '12345678-1234-4234-8234-123456789abc'
const cover = shotFrame(viewer, origin, { kind: 'cover', deploymentId })!
const page = (page: number) =>
  shotFrame(viewer, origin, { kind: 'page', deploymentId, page })

test('F50-AC169 F50-AC248 Given a shot, When framed, Then only the sandboxed target fills the viewport', () => {
  expect(cover.page).toBe(1)
  expect(cover.body).toContain(`src="${origin}/"`)
  expect(page(1)?.body).toContain(`src="${origin}/#1"`)
  const { body } = page(200)!
  expect(body.match(/<iframe/g)).toHaveLength(1)
  expect(body).toContain('width="1280"')
  expect(body).toContain('height="720"')
  expect(body).toContain('sandbox="allow-scripts allow-same-origin"')
  expect(body).toContain('referrerpolicy="no-referrer"')
  expect(body).not.toContain('fullscreen')
  expect(body).toContain(`src="${origin}/#200"`)
})

test('F50-AC248 Given a deck URL, When framing a shot, Then the parent CSP allows only frames from the deck origin and inline styles', () => {
  const frame = shotFrame(viewer, origin + '/index.html', {
    kind: 'cover',
    deploymentId,
  })!
  expect(frame.csp).toBe(
    `default-src 'none'; frame-src ${origin}; style-src 'unsafe-inline'`,
  )
})

test.each([
  [true, cover.url, 'GET', 'respond'],
  [true, viewer + '/other', 'GET', 'abort'],
  [true, origin + '/', 'GET', 'abort'],
  [false, cover.url, 'GET', 'abort'],
  [true, cover.url, 'HEAD', 'abort'],
  [true, cover.url, 'POST', 'abort'],
])(
  'F50-AC248 Given a top-level navigation (first=%s), When requesting %s with %s, Then the action is %s',
  (first, url, method, expected) => {
    const request = {
      url,
      method,
      preflightFor: null,
      navigation: true,
      mainFrame: true,
    }
    expect(frameAction(cover, request, first, false)).toBe(expected)
  },
)

test.each([
  [true, origin + '/', 'GET', 'continue'],
  [false, origin + '/style.css', 'GET', 'continue'],
  [false, origin + '/', 'POST', 'abort'],
  [true, cover.url, 'GET', 'abort'],
  [false, viewer + '/private', 'GET', 'abort'],
  [false, viewer + './private', 'GET', 'abort'],
  [true, 'https://cdn.example/', 'GET', 'abort'],
  [false, 'https://cdn.example/font', 'GET', 'continue'],
  [false, 'http://localhost/', 'GET', 'abort'],
])(
  'F50-AC248 Given a direct child frame (navigation=%s), When requesting %s with %s, Then the action is %s',
  (navigation, url, method, expected) => {
    const request = {
      url,
      method,
      preflightFor: null,
      navigation,
      mainFrame: false,
    }
    expect(frameAction(cover, request, false, true)).toBe(expected)
  },
)

test.each([
  [true, origin + '/', 'continue'],
  [true, 'https://cdn.example/', 'continue'],
  [false, 'https://cdn.example/font', 'continue'],
  [true, viewer + '/private', 'abort'],
  [false, viewer + './private', 'abort'],
  [true, 'http://localhost/', 'abort'],
])(
  'F50-AC248 Given a grandchild frame (navigation=%s), When requesting %s, Then the action is %s',
  (navigation, url, expected) => {
    const request = {
      url,
      method: 'GET',
      preflightFor: null,
      navigation,
      mainFrame: false,
    }
    expect(frameAction(cover, request, false, false)).toBe(expected)
  },
)

test.each(['data:,slide', 'file:///slide.html', 'ftp://deck.example/'])(
  'F50-AC247 Given a deck at %s, When framing a shot, Then no target opens',
  (deck) => {
    expect(shotFrame(viewer, deck, { kind: 'cover', deploymentId })).toBeNull()
  },
)

test('F50-AC247 Given invalid page numbers, When parsed or framed, Then no target opens', () => {
  expect(parsePageFile(deploymentId, '01.jpg')).toBeNull()
  for (const n of [0, 1.5, 201, NaN]) expect(page(n)).toBeNull()
})

const caps = { maxSentences: 200, maxSentenceChars: 2000, maxTotalChars: 10000 }
const start = { kind: 'page' } as const
const notice = { type: 'slide:page', page: 1 }
const reply = (data: unknown) => ({ fromFrame: true, origin, data })
const pending = nextFrameState(start, cover, reply(notice), 'a', caps, 'en')
const text = { type: 'slide:text', page: 1, id: 'shot-a', texts: ['本文'] }

test('F50-AC169 Given a cover, When reports are early or unrelated, Then only its own page starts one current-page request', () => {
  for (const event of [
    { ...reply(notice), fromFrame: false },
    { ...reply(notice), origin: viewer },
    reply({ ...notice, page: '01' }),
    reply(text),
    reply(null),
  ])
    expect(nextFrameState(start, cover, event, 'a', caps, 'en')).toBe(start)
  if (pending.kind !== 'text') throw new Error('Missing request')
  expect(frameQuestion(cover, pending, caps).message).toStrictEqual({
    type: 'slide:text-request',
    id: text.id,
  })
  expect(nextFrameState(pending, cover, reply(notice), 'b', caps, 'en')).toBe(
    pending,
  )
})

test('F50-AC169 Given a pending request, When the source, origin, ID or page differs, Then no sentences are accepted', () => {
  for (const event of [
    { ...reply(text), fromFrame: false },
    { ...reply(text), origin: viewer },
  ])
    expect(nextFrameState(pending, cover, event, 'a', caps, 'en')).toEqual(
      pending,
    )
  for (const event of [
    reply({ ...text, id: 'old' }),
    reply({ ...text, page: 2 }),
    reply({ ...text, page: '01' }),
    reply({ ...notice, page: 2 }),
  ])
    expect(nextFrameState(pending, cover, event, 'a', caps, 'en')).toEqual({
      kind: 'unavailable',
      reason: 'failed',
    })
})

test('F50-AC169 F50-AC243 Given one ID, When answers repeat, Then only the first bounded sentence list counts', () => {
  const full = '文'.repeat(2000)
  const finish = (texts: unknown) =>
    nextFrameState(pending, cover, reply({ ...text, texts }), 'a', caps, 'en')
  for (const texts of [Array(200).fill('文'), Array(5).fill(full)]) {
    const done = finish(texts)
    expect(done).toEqual({ kind: 'texts', id: text.id, texts })
    expect(nextFrameState(done, cover, reply(text), 'a', caps, 'en')).toBe(done)
  }
  const needless = (reason: string) => ({ kind: 'not-needed', reason })
  expect(finish([])).toEqual(needless('no-text'))
  expect(finish(['Hello'])).toEqual(needless('same-language'))
  for (const texts of [
    null,
    [' '],
    [1],
    [full + '文'],
    [...Array(5).fill(full), '文'],
  ])
    expect(finish(texts)).toEqual({ kind: 'unavailable', reason: 'failed' })
})

test('F50-AC297 Given too many sentences, When reading the page, Then the exclusion is final', () => {
  for (const texts of [Array(201).fill('文'), 'too-many']) {
    const event = reply({ ...text, texts })
    expect(nextFrameState(pending, cover, event, 'a', caps, 'en')).toEqual({
      kind: 'not-needed',
      reason: 'too-many',
    })
  }
})

test('F50-AC297 Given a page report, When reading the total, Then only a valid count from the deck is accepted even on a page mismatch', () => {
  for (const total of [1, 201, 9999])
    expect(frameTotal(cover, reply({ ...notice, total }))).toBe(total)
  expect(frameTotal(cover, reply({ ...notice, page: 2, total: 2 }))).toBe(2)
  for (const total of [undefined, 0, -1, 1.5, '2', 10000, Number.MAX_VALUE])
    expect(
      frameTotal(cover, reply({ ...notice, total, readable: 3 })),
    ).toBeUndefined()
  const report = reply({ ...notice, total: 2 })
  for (const event of [
    { ...report, fromFrame: false },
    { ...report, origin: viewer },
    reply({ ...text, total: 2 }),
    reply({ ...notice, page: 2, total: 1 }),
  ])
    expect(frameTotal(cover, event)).toBeUndefined()
})
