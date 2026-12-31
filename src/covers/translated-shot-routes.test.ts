import puppeteer from '@cloudflare/puppeteer'
import { afterEach, expect, test, vi } from 'vitest'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { deckIdSchema } from '../decks/deck-id'
import * as routes from '../translations/shared-routes'
import type { StoredTranslation } from '../translations/store'
import { FLAT_SHOT_RETRY_MS, SHOT_DEADLINE_MS } from './shot'
import {
  takeTranslatedShot,
  translateShotTexts,
} from './translated-shot-routes'

const deck = 'https://deck.example'
const caps = { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 30 }
const limits = { caps } as Parameters<typeof translateShotTexts>[1]
const failed = { kind: 'unavailable', reason: 'failed' } as const
const limit = { kind: 'unavailable', reason: 'limit' } as const
const same = { kind: 'not-needed', reason: 'same-language' } as const
const other = { kind: 'not-needed', reason: 'other-language' } as const
const translated = { kind: 'translated', texts: ['Body'] } as const
type Translate = Parameters<typeof takeTranslatedShot>[1]['translate']

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function capture(mode = 'ok', translate: Translate = async () => translated) {
  const events: string[] = []
  const waitUntil = vi.fn<(work: Promise<unknown>) => void>()
  let id: string
  const binding: FakeBrowserBinding = {
    evaluate: async (question) => {
      const { message } = question as { message: { type: string; id: string } }
      events.push(message.type)
      const reply = (data: unknown) => ({ origin: deck, fromFrame: true, data })
      if (message.type === 'slide:text-request') {
        id = message.id
        const texts = mode === 'english' ? ['Body'] : ['本文']
        if (mode === 'excess') texts.push('文', '文')
        return reply({ type: 'slide:text', page: 1, id, texts })
      }
      if (message.type === 'slide:translation') {
        expect(message).toEqual({
          type: 'slide:translation',
          id,
          texts: ['Body'],
        })
        const ack = mode === 'wrong' ? 'old' : id
        return reply({ type: 'slide:translated', id: ack })
      }
      const turn = mode === 'turn' && events.includes('shoot')
      return reply({ type: 'slide:page', page: turn ? 2 : 1, total: 5 })
    },
    shoot: () => {
      events.push('shoot')
      if (mode === 'error') throw new Error('detached')
      return new Response(new Uint8Array(mode === 'flat' ? 100 : 8000))
    },
  }
  async function run() {
    const browser = await puppeteer.launch(
      binding as unknown as Parameters<typeof puppeteer.launch>[0],
    )
    return takeTranslatedShot(await browser.newPage(), {
      viewer: 'https://viewer.example',
      deck,
      target: { kind: 'cover', deploymentId: 'deck' },
      language: 'en',
      limits,
      translate: (texts, policy) => {
        events.push('translate')
        return translate(texts, policy)
      },
      waitUntil,
      remainingMs: SHOT_DEADLINE_MS,
    })
  }
  return { result: run(), events, waitUntil, binding }
}

const start = ['slide:page-request', 'slide:text-request']
const requested = [...start, 'translate']
const applied = [...requested, 'slide:translation']
const attempt = ['slide:page-request', 'shoot', 'slide:page-request']
const shot = [...applied, ...attempt]

test('F50-AC242 F50-AC190 Given a confirmed translation, When capturing, Then the page is checked before and after the JPEG', async () => {
  const { result, events, binding } = capture()
  expect(await result).toMatchObject({ kind: 'shot', total: 5 })
  expect(events).toEqual(shot)
  expect(binding.seen?.screenshot).toEqual({ type: 'jpeg', quality: 85 })
})

test.each([
  [
    'english',
    translated,
    { kind: 'not-needed', reason: 'same-language' },
    start,
  ],
  ['excess', translated, { kind: 'not-needed', reason: 'too-many' }, start],
  ['same', same, same, requested],
  ['other', other, other, requested],
  ['limit', limit, limit, requested],
  ['failed', failed, failed, requested],
  ['count', { kind: 'translated', texts: [] }, failed, requested],
  ['wrong', translated, failed, applied],
  ['error', translated, failed, [...applied, 'slide:page-request', 'shoot']],
  ['flat', translated, failed, [...shot, ...attempt]],
] as const)(
  'F50-AC240 F50-AC243 F50-AC297 F50-AC258 F50-AC190 Given %s, When capturing, Then the reason and total survive and capture stops at the expected step',
  async (mode, answer, outcome, expected) => {
    vi.useFakeTimers()
    const { result, events } = capture(mode, async () => answer)
    await vi.advanceTimersByTimeAsync(FLAT_SHOT_RETRY_MS)
    expect(await result).toEqual({ ...outcome, total: 5 })
    expect(events).toEqual(expected)
  },
)

test('F50-AC190 Given a non-flat JPEG, When the page changes during capture, Then the post-shot check discards it', async () => {
  const { result, events } = capture('turn')
  expect(await result).toEqual({ ...failed, total: 5 })
  expect(events).toEqual(shot)
})

test.each(['AI', 'D1', 'stored', 'budget'] as const)(
  'F50-AC243 F50-AC297 F50-AC258 Given a %s outcome, When translating the shot, Then errors, refusals and limits stay distinct',
  async (mode) => {
    vi.spyOn(routes, 'translationPorts').mockReturnValue({
      find: async () => {
        if (mode === 'D1') throw new Error('read failed')
        return mode === 'stored' ? { kind: 'untranslatable' } : null
      },
      reserve: async () => mode !== 'budget',
      ask: async () => {
        throw new Error('AI failed')
      },
      save: async () => {},
    })
    const result = await translateShotTexts(
      {} as Env,
      limits,
      'owner',
      deckIdSchema.parse('talk'),
      ['本文'],
      'en',
    )
    const expected = { AI: failed, D1: failed, stored: other, budget: limit }
    expect(result).toEqual(expected[mode])
  },
)

test('F50-AC243 Given empty or oversized normalized sentences, When translating, Then the request fails before storage or AI', async () => {
  const ports = vi.spyOn(routes, 'translationPorts')
  for (const texts of [[], [' '], ['文'.repeat(19) + '\u0344']]) {
    expect(
      await translateShotTexts(
        {} as Env,
        limits,
        'owner',
        deckIdSchema.parse('talk'),
        texts,
        'en',
      ),
    ).toEqual(failed)
  }
  expect(ports).not.toHaveBeenCalled()
})

test('F50-AC241 F50-AC189 Given a late answer, When waitUntil finishes saving, Then a retry reuses it without another reservation or model call', async () => {
  vi.useFakeTimers()
  const started = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<string>()
  const saved = new Map<string, StoredTranslation>()
  const reserve = vi.fn(async () => true)
  const ask = vi.fn(() => {
    started.resolve()
    return answer.promise
  })
  vi.spyOn(routes, 'translationPorts').mockReturnValue({
    reserve,
    ask,
    find: async (key) => saved.get(JSON.stringify(key)) ?? null,
    save: async (key, value) => {
      saved.set(JSON.stringify(key), value)
    },
  })
  const translate: Translate = (texts, limits) =>
    translateShotTexts(
      {} as Env,
      limits,
      'owner',
      deckIdSchema.parse('talk'),
      texts,
      'en',
    )
  const { result, events, waitUntil } = capture('ok', translate)
  await started.promise
  await vi.advanceTimersByTimeAsync(SHOT_DEADLINE_MS)
  expect(await result).toEqual({ ...failed, total: 5 })
  expect(saved.size).toBe(0)
  answer.resolve('{"page":1,"source":"ja","texts":["Body"]}')
  await waitUntil.mock.calls[0][0]
  expect(saved.size).toBe(1)
  expect(events).toEqual(requested)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await capture('ok', translate).result).toMatchObject({ kind: 'shot' })
  expect(reserve).toHaveBeenCalledOnce()
  expect(ask).toHaveBeenCalledOnce()
})
