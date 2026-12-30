import { expect, test } from 'vitest'
import { TEST_ORIGIN } from '../publication/test-support'
import {
  addressOf,
  focusIn,
  frameAt,
  later,
  pressInDeck,
  realTools,
  revealShown,
  totalTold,
  wordsIn,
  wordsShown,
} from './test-real-tools'
import {
  OPENS_AT_THREE,
  REVEAL,
  SLIDEV,
  SURAIDO,
  TOOLS,
} from './test-tool-output'

// Opening the slides at a page, and turning them, on the output of each tool.
const { deployments, withPage, withClock } = await realTools(
  [...TOOLS, ...SURAIDO, ...REVEAL.slice(0, 4), ...SLIDEV].map(
    ({ slug }) => slug,
  ),
)

test.each(TOOLS)(
  '$acs, F03-AC284: Given the real output of $slug, When the reader opens /@owner/$slug/3 and turns a page, Then page 3 shows, the address becomes /4, and the viewer has the total $total',
  async ({ slug, shown, three, four, total }) => {
    await withPage(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
        .toContain(three)
      // Reading page 3 has not turned the address on its own.
      expect(new URL(page.url()).pathname).toBe(`/@owner/${slug}/3`)
      // The key is sent as an event in the frame, as peitho's own handler
      // reads it: a key pressed through the browser goes to the page that
      // holds the focus, which is not the frame until a reader clicks it.
      await deck
        .locator('body')
        .dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true })
      await expect
        .poll(() => deck.locator(shown).innerText(), { timeout: 20000 })
        .toContain(four)
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      await expect.poll(() => totalTold(page)).toBe(total)
    })
  },
  60000,
)

test.each(REVEAL.filter((_, index) => index < 3))(
  '$acs, F03-AC284: Given the real output of reveal.js ($slug), When the reader opens /@owner/$slug/3 and turns a page, Then page 3 shows, the address stays at 3, and it becomes /4 after the turn, of 5 pages',
  async ({ slug }) => {
    await withClock(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => revealShown(deck), { timeout: 20000 })
        .toContain('charlie')
      // Settle: the slides are not moved on after they show page 3.
      await later(page, 1000)
      expect(await revealShown(deck)).toContain('charlie')
      expect(addressOf(page)).toBe(`/@owner/${slug}/3`)
      await pressInDeck(page, 'ArrowRight')
      await expect
        .poll(() => revealShown(deck), { timeout: 20000 })
        .toContain('delta')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      await expect.poll(() => totalTold(page)).toBe('5')
      await pressInDeck(page, 'ArrowLeft')
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/3`)
    })
  },
  60000,
)

test('F03-AC191, F03-AC192, F03-AC284: Given the real output of Slidev, When the reader opens /@owner/slidev/3 and turns a page, Then page 3 shows with the address at 3, and going on shows page 4 with the address at /4, with no total told', async () => {
  await withClock(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/slidev/3`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['charlie'])
    // Slidev redirects a path of its own after it starts: let it settle.
    await later(page, 1500)
    expect(await wordsShown(deck)).toEqual(['charlie'])
    expect(addressOf(page)).toBe('/@owner/slidev/3')
    expect(new URL(frameAt(page), 'https://x').pathname).toBe('/3')
    await pressInDeck(page, 'ArrowRight')
    await expect
      .poll(() => wordsShown(deck), { timeout: 20000 })
      .toEqual(['delta'])
    await page.waitForURL((url) => url.pathname === '/@owner/slidev/4')
    expect(await totalTold(page)).toBeNull()
    await pressInDeck(page, 'ArrowLeft')
    await page.waitForURL((url) => url.pathname === '/@owner/slidev/3')
  })
}, 60000)

test.each(['suraido', 'suraido-plain'])(
  'F03-AC184, F03-AC185, F03-AC186, F03-AC284: Given the real output of suraido.js (%s), When the reader opens /@owner/<slug>/3, turns to page 4 and back to page 1, Then page 3 shows with the address at 3, then /4 of 5 pages, then no number',
  async (slug) => {
    await withClock(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const deck = page.frameLocator('iframe#deck')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['charlie'])
      // Settled: the slides were recognised and moved on to page 3, if they
      // showed another first (the address is not the slides' to change).
      await later(page, 1500)
      expect(await wordsShown(deck)).toEqual(['charlie'])
      expect(addressOf(page)).toBe(`/@owner/${slug}/3`)
      await pressInDeck(page, 'ArrowRight')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['delta'])
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}/4`)
      await expect.poll(() => totalTold(page)).toBe('5')
      for (let back = 0; back < 3; back++) await pressInDeck(page, 'ArrowLeft')
      await expect
        .poll(() => wordsShown(deck), { timeout: 20000 })
        .toEqual(['alpha'])
      await page.waitForURL((url) => url.pathname === `/@owner/${slug}`)
    })
  },
  60000,
)

test.each(OPENS_AT_THREE)(
  'F03-AC194: Given the real output of %s, When its version is opened as the page itself at /#3, as the capture of the page image does, Then page 3 shows, and the next page is 4',
  async (_name, slug) => {
    await withClock(async (page) => {
      await page.goto(`https://d-${deployments.get(slug)}.content.example/#3`)
      await expect
        .poll(() => wordsIn(page.mainFrame()), { timeout: 20000 })
        .toEqual(['charlie'])
      await later(page, 1000)
      expect(await wordsIn(page.mainFrame())).toEqual(['charlie'])
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => wordsIn(page.mainFrame())).toEqual(['delta'])
    })
  },
  60000,
)

test.each(OPENS_AT_THREE)(
  'F03-AC198: Given the real output of %s in an embed on another site, When /embed/@owner/<slug>/3 is opened, Then page 3 shows, and the next page is 4',
  async (_name, slug) => {
    await withClock(async (page) => {
      await page.route('https://blog.example/post', (route) =>
        route.fulfill({
          contentType: 'text/html',
          body: `<!doctype html><title>post</title><iframe src="${TEST_ORIGIN}/embed/@owner/${slug}/3" width="800" height="500"></iframe>`,
        }),
      )
      await page.goto('https://blog.example/post')
      const slides = () =>
        page.frames().find((frame) => frame.url().includes('.content.example'))
      await expect
        .poll(
          async () => {
            const frame = slides()
            return frame ? wordsIn(frame) : []
          },
          { timeout: 20000 },
        )
        .toEqual(['charlie'])
      await later(page, 1000)
      expect(await wordsIn(slides()!)).toEqual(['charlie'])
      await (await slides()!.frameElement()).focus()
      await focusIn(slides()!)
      await page.keyboard.press('ArrowRight')
      await expect.poll(() => wordsIn(slides()!)).toEqual(['delta'])
    })
  },
  60000,
)

test('F03-AC190: Given the real output of reveal.js whose page 3 shows its lines one at a time, When the reader steps through them, Then the address stays at page 3 until the next page', async () => {
  await withClock(async (page) => {
    // The slides may tell a page again that they have told.
    const told: number[] = []
    await page.exposeFunction('told', (n: number) => {
      if (told.at(-1) !== n) told.push(n)
    })
    await page.addInitScript(() =>
      addEventListener('message', ({ source, data }) => {
        // Pages of theirs are in the article under them, and tell theirs too.
        const slides = document.querySelector<HTMLIFrameElement>('iframe#deck')
        if (data?.type === 'slide:page' && source === slides?.contentWindow)
          (window as unknown as { told: (n: number) => void }).told(data.page)
      }),
    )
    await page.goto(`${TEST_ORIGIN}/@owner/revealjs-fragments/3`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => revealShown(deck), { timeout: 20000 })
      .toContain('charlie')
    for (const step of ['first-step', 'second-step']) {
      await pressInDeck(page, 'ArrowRight')
      await expect
        .poll(() =>
          deck.locator(`.fragment.visible:has-text("${step}")`).count(),
        )
        .toBe(1)
      await later(page, 500)
      expect(addressOf(page)).toBe('/@owner/revealjs-fragments/3')
    }
    expect(told).toEqual([3])
    await pressInDeck(page, 'ArrowRight')
    await expect
      .poll(() => revealShown(deck), { timeout: 20000 })
      .toContain('delta')
    await page.waitForURL(
      (url) => url.pathname === '/@owner/revealjs-fragments/4',
    )
    expect(told).toEqual([3, 4])
  })
}, 60000)
