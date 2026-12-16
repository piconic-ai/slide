import puppeteer from '@cloudflare/puppeteer'
import { afterEach, expect, test, vi } from 'vitest'
import type { FakeBrowserBinding } from '../test-browser-setup'
import * as routes from '../translations/routes'
import type { StoredTranslation } from '../translations/store'
import { FLAT_SHOT_RETRY_MS, SHOT_DEADLINE_MS } from './shot'
import {
  takeTranslatedShot,
  translateShotTexts,
} from './translated-shot-routes'

const deck = 'https://deck.example'
const caps = { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 30 }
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
      return reply({ type: 'slide:page', page: turn ? 2 : 1 })
    },
    shoot: () => {
      events.push('shoot')
      if (mode === 'error') throw new Error('detached')
      return new Response(new Uint8Array(mode === 'ok' ? 8000 : 100))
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
      caps,
      translate: (texts) => {
        events.push('translate')
        return translate(texts)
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
const shot = [...applied, 'slide:page-request', 'shoot']

test('F50-AC170 F50-AC190 Given a confirmed translation, When capturing, Then the page is checked just before the JPEG', async () => {
  const { result, events, binding } = capture()
  expect(await result).toMatchObject({ kind: 'shot' })
  expect(events).toEqual(shot)
  expect(binding.seen?.screenshot).toEqual({ type: 'jpeg', quality: 85 })
})

test.each([
  ['english', translated, 'not-needed', start],
  ['language', { kind: 'not-needed' }, 'not-needed', requested],
  ['limit', { kind: 'unavailable' }, 'unavailable', requested],
  ['count', { kind: 'translated', texts: [] }, 'unavailable', requested],
  ['wrong', translated, 'unavailable', applied],
  ['error', translated, 'unavailable', shot],
  ['turn', translated, 'unavailable', [...shot, 'slide:page-request']],
  ['flat', translated, 'unavailable', [...shot, 'slide:page-request', 'shoot']],
] as const)(
  'F50-AC167 F50-AC171 F50-AC190 Given %s, When capturing, Then capture stops at the expected step',
  async (mode, answer, kind, expected) => {
    vi.useFakeTimers()
    const { result, events } = capture(mode, async () => answer)
    await vi.advanceTimersByTimeAsync(FLAT_SHOT_RETRY_MS)
    expect(await result).toEqual({ kind })
    expect(events).toEqual(expected)
  },
)

test('F50-AC168 F50-AC189 Given a late answer, When waitUntil finishes saving, Then a retry reuses it without another reservation or model call', async () => {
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
  const limits = { caps } as Parameters<typeof translateShotTexts>[1]
  const translate: Translate = (texts) =>
    translateShotTexts({} as Env, limits, 'owner', texts)
  const { result, events, waitUntil } = capture('ok', translate)
  await started.promise
  await vi.advanceTimersByTimeAsync(SHOT_DEADLINE_MS)
  expect(await result).toEqual({ kind: 'unavailable' })
  expect(saved.size).toBe(0)
  answer.resolve('{"source":"ja","texts":["Body"]}')
  await waitUntil.mock.calls[0][0]
  expect(saved.size).toBe(1)
  expect(events).toEqual(requested)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(await capture('ok', translate).result).toMatchObject({ kind: 'shot' })
  expect(reserve).toHaveBeenCalledOnce()
  expect(ask).toHaveBeenCalledOnce()
})
