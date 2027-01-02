import type { Page } from 'playwright'
import { expect, test } from 'vitest'
import { TEST_ORIGIN } from '../publication/test-support'
import {
  addressOf,
  later,
  pressInDeck,
  realTools,
  revealShown,
  WORDS,
} from './test-real-tools'

const { withClock } = await realTools([
  'revealjs-vertical',
  'revealjs-vertical-edges',
])

/** The address of a page; the first has no number in it. */
const pathOf = (slug: string, at: number) =>
  `/@owner/${slug}${at === 1 ? '' : `/${at}`}`

/** Opens the slides at a page and waits for the slide that should show. */
async function openRevealAt(page: Page, slug: string, at: number) {
  await page.goto(`${TEST_ORIGIN}/@owner/${slug}/${at}`)
  const deck = page.frameLocator('iframe#deck')
  await expect
    .poll(() => revealShown(deck), { timeout: 20000 })
    .toContain(WORDS[at - 1])
  // Settle: the slides are not moved on after they show the page.
  await later(page, 800)
  expect(await revealShown(deck)).toContain(WORDS[at - 1])
  expect(addressOf(page)).toBe(pathOf(slug, at))
  return deck
}

/** Counts the keys that reach the page and its slides, to say where one went (#1002). */
async function watchKeys(page: Page) {
  const count = () => {
    const w = window as unknown as { __keys?: string[] }
    w.__keys = []
    addEventListener('keydown', (event) => w.__keys!.push(event.key), true)
  }
  await page.evaluate(count).catch(() => {})
  await page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))
    ?.evaluate(count)
    .catch(() => {})
}

/**
 * Adds where a key went and what reveal.js was doing to a failed wait, so a
 * failure that only CI shows says whether the key reached the slides and
 * whether they were ready for it. It only reads: the verdict is the original
 * error (#1002).
 */
async function withDeckState(page: Page, error: unknown) {
  const slides = page
    .frames()
    .find((frame) => frame.url().includes('.content.example'))
  const within = <T>(read: Promise<T> | undefined) =>
    Promise.race([
      read ?? Promise.resolve('no frame'),
      new Promise<string>((resolve) =>
        setTimeout(() => resolve('unreadable in 2s'), 2000),
      ),
    ]).catch((reason) => `error: ${reason}`)
  const detail = JSON.stringify({
    url: page.url(),
    page: await within(
      page.evaluate(() => ({
        keys: (window as unknown as { __keys?: string[] }).__keys,
        focus: document.hasFocus(),
        active: document.activeElement?.localName,
      })),
    ),
    slides: await within(
      slides?.evaluate(() => {
        type Reveal = {
          isReady(): boolean
          getIndices(): unknown
          isOverview(): boolean
          isPaused(): boolean
          getConfig(): { keyboard?: unknown; navigationMode?: string }
        }
        const reveal = (window as unknown as { Reveal?: Reveal }).Reveal
        return {
          keys: (window as unknown as { __keys?: string[] }).__keys,
          focus: document.hasFocus(),
          active: document.activeElement?.localName,
          ready: reveal?.isReady(),
          indices: reveal?.getIndices(),
          overview: reveal?.isOverview(),
          paused: reveal?.isPaused(),
          keyboard: reveal?.getConfig().keyboard,
          mode: reveal?.getConfig().navigationMode,
        }
      }),
    ),
  })
  if (error instanceof Error) error.message += `\ndeck: ${detail}`
  return error
}

// Page 1 is column 1, pages 2 to 4 are the three slides of column 2 from the
// top, page 5 is column 3 (F03-AC199). Which place a page is, is checked for
// every place in src/pages/reading.pure.test.ts; here, that reveal.js goes to
// it, and tells where it went.
test.each([
  ['F03-AC199, F03-AC201', 'top of the column', 2, 'ArrowRight', 5],
  ['F03-AC199, F03-AC200', 'middle of the column', 3, 'ArrowDown', 4],
  ['F03-AC199, F03-AC201', 'bottom of the column', 4, 'ArrowRight', 5],
  ['F03-AC199', 'column after it', 5, 'ArrowLeft', 2],
] as const)(
  '%s: Given the slides of reveal.js opened at the %s (page %i), When the reader presses %s, Then the slide of that place showed, and the address becomes /%i',
  async (_acs, _where, from, key, to) => {
    await withClock(async (page) => {
      const deck = await openRevealAt(page, 'revealjs-vertical', from)
      await watchKeys(page)
      await pressInDeck(page, key)
      try {
        await expect
          .poll(() => revealShown(deck), { timeout: 20000 })
          .toContain(WORDS[to - 1])
      } catch (error) {
        throw await withDeckState(page, error)
      }
      await page.waitForURL(
        (url) => url.pathname === pathOf('revealjs-vertical', to),
      )
    })
  },
  60000,
)

test.each([
  [
    'revealjs-vertical',
    [
      ['ArrowRight', 2],
      ['ArrowDown', 3],
      ['ArrowDown', 4],
      ['ArrowUp', 3],
      ['ArrowRight', 5],
      // reveal.js goes back to the slide of the column that showed last.
      ['ArrowLeft', 3],
      ['ArrowLeft', 1],
      ['ArrowUp', 1],
    ],
  ],
  [
    'revealjs-vertical-edges',
    [
      ['ArrowDown', 2],
      ['ArrowRight', 3],
      ['ArrowRight', 4],
      ['ArrowDown', 5],
      ['ArrowUp', 4],
      ['ArrowLeft', 3],
      ['ArrowLeft', 2],
      ['ArrowUp', 1],
    ],
  ],
] as const)(
  'F03-AC199, F03-AC200, F03-AC201: Given the slides %s opened at page 1, When the reader goes right, down, up and left, Then after every key the address names the place of the slide that shows, in reading order',
  async (slug, steps) => {
    await withClock(async (page) => {
      const deck = await openRevealAt(page, slug, 1)
      for (const [key, at] of steps) {
        await pressInDeck(page, key)
        await expect
          .poll(() => revealShown(deck), { message: `after ${key}` })
          .toContain(WORDS[at - 1])
        await page.waitForURL((url) => url.pathname === pathOf(slug, at))
        // Neither goes on by itself.
        await later(page, 900)
        expect(await revealShown(deck)).toContain(WORDS[at - 1])
        expect(addressOf(page)).toBe(pathOf(slug, at))
      }
    })
  },
  60000,
)
