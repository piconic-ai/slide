import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import server from '../app/routes'
import { applyMigrations } from '../db/test-migrations'
import {
  seedPublic,
  signIn,
  TEST_ORIGIN,
  testEnv,
} from '../publication/test-support'
import { createTranslationChoice } from '../share/translation-choice-client'
import { getPlatformProxy } from '../test-platform'
import { watchArticleFrameTranslation } from './article-frame-translation-client'
import { keepArticle } from './store'

const platform = await getPlatformProxy<Env>({ persist: false })
const env = testEnv(platform.env)
const db = env.DB
const limits = {
  uncheckedSentencesAccepted: true,
  monthlyBudgetUnits: 100,
  authorMonthlyBudgetUnits: 100,
  unitsPerMillionChars: 1,
  authorWindowSeconds: 60,
  authorPagesPerWindow: 10,
  maxSentences: 5,
  maxSentenceChars: 80,
  maxTotalChars: 200,
}
const enabled = Object.assign({ ...env }, { TRANSLATION_LIMITS: limits })

beforeAll(async () => {
  await applyMigrations(db)
  await signIn(env)
})
afterAll(() => platform.dispose())

test.each([
  ['frame', TEST_ORIGIN + '/@owner/frame/3', true],
  ['none', 'Sky', false],
  ['prose', '星空', true],
] as const)(
  'F50-AC225: Given the %s fixture, When the article is served in English, Then only a frame or translatable prose reserves the row',
  async (slug, body, reserved) => {
    await seedPublic(db, slug, 1, slug === 'frame' ? '空' : 'Sky')
    await keepArticle(db, {
      deckId: slug,
      body,
      status: 'published',
      citations: [],
      now: 5,
    })
    const response = await server.fetch(
      new Request(TEST_ORIGIN + '/@owner/' + slug + '?lang=en'),
      enabled,
    )
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('data-viewer-article')
    expect(html.includes('<div data-article-frame=')).toBe(slug === 'frame')
    expect(html.includes('data-article-translation=""')).toBe(slug === 'prose')
    const part = html.match(/<div\b[^>]*data-viewer-translation=""[^>]*>/)?.[0]
    expect(part).toBeDefined()
    expect(part?.includes(' hidden=""')).toBe(!reserved)
    const row = html
      .slice(html.indexOf('data-viewer-translation'))
      .match(/<div\b[^>]*class="viewer-notice"[^>]*>/)?.[0]
    expect(row).toContain('data-idle=""')
    expect(row).toContain('aria-hidden="true"')
  },
)

test('F50-AC225 F50-AC226 F50-AC213: Given a distant box and a translated frame, When the frame is remounted, Then only the new acknowledgement restores the notice before a page mismatch hides it', () => {
  const origin = 'https://d-public.example'
  const child = { postMessage: vi.fn() }
  const frame = Object.assign(new EventTarget(), {
    isConnected: true,
    src: origin + '/#3',
    contentWindow: child,
  })
  const dataset = { articleFrame: origin, articleFramePage: '3' }
  const boxes = [
    { dataset, querySelector: () => frame },
    { dataset, querySelector: () => null },
  ]
  const viewer = Object.assign(new EventTarget() as Element, {
    ownerDocument: { location: { origin: TEST_ORIGIN } },
    querySelector: () => ({ src: origin + '/' }),
    querySelectorAll: () => boxes,
    contains: (box: (typeof boxes)[number]) => boxes.includes(box),
  })
  let sync = () => {}
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: () => void) {
        sync = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  function send(data: unknown) {
    window.dispatchEvent(
      Object.assign(new Event('message'), { origin, source: child, data }),
    )
  }
  const choice = createTranslationChoice()
  const states: string[] = []
  const stop = watchArticleFrameTranslation(viewer, {
    source: { answered: () => ['Sky'], get: async () => null },
    choice,
    target: 'en',
    caps: { maxSentences: 5, maxSentenceChars: 80, maxTotalChars: 200 },
    onNotice: (state) => states.push(state),
  })
  try {
    send({ type: 'slide:page', page: 3 })
    const { id } = child.postMessage.mock.calls.at(-1)![0]
    send({ type: 'slide:text', id, page: 3, texts: ['星空'] })
    expect(states).toEqual(['reserved'])
    send({ type: 'slide:translated', id })
    send({ type: 'slide:translated', id })
    expect(states).toEqual(['reserved', 'shown'])
    const mounted = boxes.shift()!
    sync()
    expect(states.at(-1)).toBe('reserved')
    choice.dispatch({ kind: 'original' })
    choice.dispatch({ kind: 'auto' })
    boxes.splice(0, 1, mounted)
    sync()
    send({ type: 'slide:page', page: 3 })
    const next = child.postMessage.mock.lastCall![0]
    send({ type: 'slide:text', id: next.id, page: 3, texts: ['星空'] })
    const translation = child.postMessage.mock.lastCall![0]
    expect(translation.type).toBe('slide:translation')
    expect(translation.id).not.toBe(id)
    send({ type: 'slide:translated', id })
    expect(states.at(-1)).toBe('reserved')
    send({ type: 'slide:translated', id: translation.id })
    expect(states.at(-1)).toBe('shown')
    send({ type: 'slide:page', page: 2 })
    expect(states).toEqual([
      'reserved',
      'shown',
      'reserved',
      'hidden',
      'reserved',
      'shown',
      'hidden',
    ])
  } finally {
    stop()
    vi.unstubAllGlobals()
  }
})
