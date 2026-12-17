import puppeteer from '@cloudflare/puppeteer'
import { expect, test, vi } from 'vitest'
import type { FakeBrowserBinding } from '../test-browser-setup'
import { SHOT_DEADLINE_MS } from './shot'
import { shotFrame } from './shot-frame'
import { shotSentences } from './shot-frame-routes'

const viewer = 'https://viewer.example'
const deck = 'https://deck.example'
const target = { kind: 'cover', deploymentId: 'deck' } as const
const caps = { maxSentences: 2, maxSentenceChars: 10, maxTotalChars: 20 }
const failed = { kind: 'unavailable', reason: 'failed' }
const shoot = () => new Response()

async function read(binding: FakeBrowserBinding, remainingMs?: number) {
  const browser = await puppeteer.launch(
    binding as unknown as Parameters<typeof puppeteer.launch>[0],
  )
  const page = await browser.newPage()
  return shotSentences(page, viewer, deck, target, caps, 'en', remainingMs)
}

test('F50-AC248 F50-AC243 Given an intercepted shot, When the frame detaches, Then the parent received its CSP, only permitted requests went out and no text returns', async () => {
  const { url, body, csp } = shotFrame(viewer, deck, target)!
  const parent = { url, navigation: true, mainFrame: true }
  const cdn = 'https://cdn.example/font'
  const binding: FakeBrowserBinding = {
    shoot,
    requests: [
      parent,
      { url: deck, navigation: true },
      { url: cdn },
      parent,
      { url: viewer + '/private' },
      { ...parent, url: deck },
      { url: cdn, navigation: true },
      { url: deck, method: 'POST' },
      { url: 'http://localhost/' },
    ],
    evaluate: async () => {
      throw new Error('frame detached')
    },
  }
  expect(await read(binding)).toEqual(failed)
  expect(binding.seen?.bypassServiceWorker).toBe(true)
  expect(binding.seen?.interception).toBe(true)
  expect(binding.responded).toEqual([
    { url, body, headers: { 'content-security-policy': csp } },
  ])
  expect(binding.continued).toEqual([deck, cdn])
  expect(binding.aborted).toEqual([
    url,
    viewer + '/private',
    deck,
    cdn,
    deck,
    'http://localhost/',
  ])
  expect(binding.closed).toBeUndefined()
})

test('F50-AC243 Given a silent frame, When the shot expires, Then no sentences are returned', async () => {
  vi.useFakeTimers()
  try {
    const evaluate = vi.fn(() => new Promise<never>(() => {}))
    const result = read({ shoot, evaluate })
    await vi.advanceTimersByTimeAsync(SHOT_DEADLINE_MS)
    expect(evaluate).toHaveBeenCalledOnce()
    expect(await result).toEqual(failed)
  } finally {
    vi.useRealTimers()
  }
})

test('F50-AC243 Given a shorter remaining deadline, When the page replies after expiry, Then no text request follows', async () => {
  vi.useFakeTimers()
  try {
    let report!: (reply: unknown) => void
    const late = new Promise<unknown>((resolve) => {
      report = resolve
    })
    const evaluate = vi.fn(() => late)
    const result = read({ shoot, evaluate }, 50)
    await vi.advanceTimersByTimeAsync(50)
    expect(await result).toEqual(failed)
    report({
      fromFrame: true,
      origin: deck,
      data: { type: 'slide:page', page: 1 },
    })
    await late
    expect(evaluate).toHaveBeenCalledOnce()
  } finally {
    vi.useRealTimers()
  }
})

test('F50-AC250 Given a different page, When it reports the deck total, Then the count survives the failed match', async () => {
  const evaluate = vi.fn(async () => ({
    fromFrame: true,
    origin: deck,
    data: { type: 'slide:page', page: 2, total: 5 },
  }))
  expect(await read({ shoot, evaluate })).toEqual({ ...failed, total: 5 })
  expect(evaluate).toHaveBeenCalledOnce()
})
