import type { Page } from 'playwright'
import { expect, test } from 'vitest'
import { TEST_ORIGIN } from '../publication/test-support'
import { frameAt, later, PIECE, realTools, wordsShown } from './test-real-tools'

const { withClock } = await realTools([
  'suraido',
  'revealjs',
  'slidev',
  'peitho',
  'marp',
  PIECE,
])

/** The pages the slides said they took a request for, in order. */
async function recordOpened(page: Page) {
  await page.addInitScript(() => {
    const opened: number[] = []
    Object.assign(window, { __opened: opened })
    addEventListener('message', ({ data, source }) => {
      const slides = document.querySelector<HTMLIFrameElement>('iframe#deck')
      if (data?.type === 'slide:opened' && source === slides?.contentWindow)
        opened.push(data.page)
    })
  })
  return () =>
    page.evaluate(() => (window as unknown as { __opened: number[] }).__opened)
}

// The article's images of pages move the slides, as the address does when
// they are opened (F03-AC193). Each is pressed after the other, so the move
// is made in slides that are already running.
test.each([
  ['suraido.js', 'suraido', ['charlie', 'echo', 'charlie']],
  ['reveal.js', 'revealjs', ['charlie', 'echo', 'charlie']],
  ['Slidev', 'slidev', ['charlie', 'echo', 'charlie']],
])(
  'F03-AC193: Given the real output of %s with an article holding images of pages 3 and 5, When the reader presses them in turn, and then 3 and 5 at once, Then the slides answer each and show the page pressed last, and the address follows',
  async (_name, slug, words) => {
    await withClock(async (page) => {
      // The viewer scrolls to the slides smoothly: a click made while it
      // moves can miss, which is not what is checked here.
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const opened = await recordOpened(page)
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['alpha'])
      // Let the slides settle where they put their own address.
      await later(page, 1500)
      for (const [at, pressed] of [3, 5, 3].entries()) {
        // The link's own click, as the page's script sees it: pressing it by
        // its place on the screen can miss while the viewer scrolls.
        await page
          .getByRole('link', { name: `スライドの ${pressed} ページへ移る` })
          .first()
          .evaluate((link) => (link as HTMLElement).click())
        await expect
          .poll(() => wordsShown(deck), { timeout: 20000 })
          .toEqual([words[at]])
        await page.waitForURL(
          (url) => url.pathname === `/@owner/${slug}/${pressed}`,
        )
      }
      expect(await opened()).toEqual([3, 5, 3])
      // Past the wait for an answer: a move by the address would show here.
      await later(page, 1200)
      expect(await wordsShown(deck)).toEqual(['charlie'])
      expect(frameAt(page)).not.toMatch(/#[35]$/)
      // Both within the wait for an answer: the last one pressed is on show.
      await page.evaluate(() => {
        for (const n of [3, 5])
          document
            .querySelector<HTMLElement>(`a[data-article-jump="${n}"]`)!
            .click()
      })
      await expect.poll(opened).toEqual([3, 5, 3, 3, 5])
      await expect.poll(() => wordsShown(deck)).toEqual(['echo'])
      await later(page, 1200)
      expect(await wordsShown(deck)).toEqual(['echo'])
      expect(frameAt(page)).not.toMatch(/#[35]$/)
    })
  },
  60000,
)

// Slides of no tool the service reads (peitho keeps its page in the query, as
// the slides were opened; Marp in the fragment) are moved as before: by the
// address of the top of the version with the page as the fragment.
test.each([
  ['peitho', 'body'],
  ['marp', '.bespoke-marp-active section'],
])(
  'F03-AC193: Given the real output of %s with an article holding images of pages 3 and 5, When the reader presses them in turn, Then the slides move to page 3, 5 and 3 again',
  async (slug, shown) => {
    await withClock(async (page) => {
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
        .toContain('alpha')
      await later(page, 1500)
      for (const [pressed, word] of [
        [3, 'charlie'],
        [5, 'echo'],
        [3, 'charlie'],
      ] as const) {
        await page
          .getByRole('link', { name: `スライドの ${pressed} ページへ移る` })
          .first()
          .evaluate((link) => (link as HTMLElement).click())
        await expect
          .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
          .toContain(word)
      }
    })
  },
  60000,
)

test('F03-AC193: Given a piece of HTML the service serves without its page script, When the reader presses the article’s images of pages 3 and 5, Then the slides are moved to /#3 and /#5 as they always were', async () => {
  await withClock(async (page) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`${TEST_ORIGIN}/@owner/piece`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => deck.locator('h1').innerText(), { timeout: 20000 })
      .toBe('piece')
    for (const pressed of [3, 5]) {
      await page
        .getByRole('link', { name: `スライドの ${pressed} ページへ移る` })
        .first()
        .evaluate((link) => (link as HTMLElement).click())
      await expect
        .poll(() => new URL(frameAt(page), 'https://x').hash, {
          timeout: 10000,
        })
        .toBe(`#${pressed}`)
    }
  })
}, 60000)
