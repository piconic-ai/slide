import { expectMark, translationMark } from '../share/test-viewer-stream'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect, test } from 'vitest'
import server from '../app/routes'
import { deployments } from '../db/schema'
import { signIn, TEST_ORIGIN, testEnv } from '../publication/test-support'
import {
  openReading,
  readingTranslationTests,
} from '../share/test-reading-translation'
import { pageReady, stylesApplied } from '../test-page-ready'
import { keepPublicFragment, publicFragmentKey } from './public-fragments'
import { keepArticle, readArticle } from './store'
import { wordsAtOnce } from '../share/test-slides-first'

const { db, seedSlides, withReader } = await readingTranslationTests(
  server,
  drizzle,
  process.env.BROWSER,
)
const url = (slug: string) => `${TEST_ORIGIN}/@owner/${slug}?lang=en`
const title = '星の観察'
const description = '冬の夜空'
const prose = '月を見る'
const label = '次の資料'
const target = url('start')
const address = 'https://example.org/stars'
const literal = '<b>Moon</b>'
const answer = [literal, 'Next deck']
const body = [
  prose,
  `\`星のコード\` ${address} [**${label}**](${target})`,
  `${TEST_ORIGIN}/@owner/sky/3`,
].join('\n\n')
const draft = '下書きの星'
// Each paragraph fills one batch of five 200-character pieces in this viewer.
const long = [
  '空'.repeat(1000),
  '~~~\n' + 'x\n'.repeat(65) + '~~~',
  '星'.repeat(1000),
].join('\n\n')
const root = '.article-text'
const piece = root + ' [data-article-piece]'
async function translatedButton(page: Page) {
  const mark = translationMark(page)
  await expectMark(page, 'on')
  return mark.button
}

beforeAll(async () => {
  await seedSlides('start', 'Start', 1)
  for (const [slug, text] of [
    ['sky', body],
    ['layout', prose],
    ['draft', draft],
    ['lengthy', long],
    ['excluded', prose + ' 固有名'],
  ]) {
    await seedSlides(slug, title, 4)
    const [deck] = await drizzle(db)
      .update(deployments)
      .set({ description })
      .where(eq(deployments.deck_id, slug))
      .returning({ id: deployments.id })
    await expect(
      keepArticle(db, {
        deckId: slug,
        body: text,
        status: slug === 'draft' ? 'draft' : 'published',
        citations: [],
        now: 5,
      }),
    ).resolves.toBe('kept')
    // Markdown does not emit translate="no". Exercise the rendered HTML boundary.
    if (slug === 'excluded') {
      const stored = await readArticle(db, slug)
      if (!stored) throw new Error('Missing published article')
      keepPublicFragment(
        publicFragmentKey(TEST_ORIGIN, deck.id, stored.revision, 'en'),
        stored.body,
        `<p>${prose} <strong translate="no">固有名</strong></p>`,
      )
    }
  }
})

type Paint = { visible: string[]; protected: string[]; black: boolean }
type Observed = Window & { articlePaints: Paint[] }

function observeArticle() {
  if (window !== top) return
  const paints: Paint[] = []
  Object.assign(window, { articlePaints: paints })
  function visible(el: Element) {
    return (
      el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      !/^rgba\(.*, 0\)$/.test(getComputedStyle(el).color)
    )
  }
  function tick() {
    const article = document.querySelector('.article-text')
    if (article) {
      const read = (selector: string) =>
        Array.from(article.querySelectorAll(selector))
          .filter(visible)
          .map((el) => el.textContent ?? '')
      let black = false
      for (
        let el = article.querySelector('[data-article-piece]');
        el;
        el = el.parentElement
      ) {
        if (getComputedStyle(el).backgroundColor === 'rgb(0, 0, 0)')
          black = true
      }
      // Probe the actual prose even if the server forgets its span.
      paints.push({
        visible: read(
          'p:first-child > span, p:first-child:not(:has(span)), a strong > span, a strong:not(:has(span))',
        ),
        protected: read(
          'code, p > a:not(:has(strong)), .article-embed-caption',
        ),
        black,
      })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

const paints = (page: Page) =>
  page.evaluate(() => (window as unknown as Observed).articlePaints)

async function painted(page: Page, text: string) {
  await expect
    .poll(async () => (await paints(page)).at(-1)?.visible[0])
    .toBe(text)
  return paints(page)
}

async function gateArticle(page: Page) {
  const gate = Promise.withResolvers<string[] | null>()
  const requests: string[][] = []
  await page.route('**/api/public/translations/**', async (route) => {
    const { texts } = route.request().postDataJSON() as { texts: string[] }
    if (texts.length === 1 && [title, description].includes(texts[0]))
      return route.fulfill({
        json: {
          translated: true,
          texts: [texts[0] === title ? 'Stars' : 'Winter sky'],
        },
      })
    if (texts.length === 1 && / 第\d+章$/.test(texts[0]))
      return route.fallback()
    requests.push(texts)
    const result = await gate.promise
    if (!result) return route.abort()
    await route.fulfill({ json: { translated: true, texts: result } })
  })
  return {
    requests,
    open: (texts: string[] | null = answer) => gate.resolve(texts),
    asked: () => expect.poll(() => requests.length).toBe(1),
  }
}

function reader(
  width: number,
  use: (
    page: Page,
    gate: Awaited<ReturnType<typeof gateArticle>>,
  ) => Promise<void>,
) {
  return withReader('start', async (page, model) => {
    model.open()
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(observeArticle)
    await page.addInitScript(wordsAtOnce)
    const gate = await gateArticle(page)
    try {
      await use(page, gate)
    } finally {
      gate.open(null)
    }
  })
}

async function checkSource(page: Page, html: string) {
  const source = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'text/html')
    const meta = (selector: string) =>
      doc.querySelector(selector)?.getAttribute('content')
    return {
      title: meta('meta[property="og:title"]'),
      description: meta('meta[name="description"]'),
      shared: meta('meta[property="og:description"]'),
      body: doc.querySelector('.article-text')?.textContent,
      embed: doc.querySelector('.article-embed')?.textContent,
    }
  }, html)
  expect(source).toMatchObject({ title, description, shared: description })
  expect(source.body).toContain(prose)
  expect(source.body).toContain(label)
  expect(source.body).not.toContain(literal)
  expect(source.embed).toContain('Page 3')
  expect(await page.locator('.article-embed').textContent()).toBe(source.embed)
}

for (const width of [390, 1280]) {
  test.each([0, 2000])(
    `F50-AC94 F50-AC104 F50-AC105 F50-AC107 F50-AC111 F50-AC115: Given a ${width}px reader, When English arrives after %i ms, Then only eligible text changes without a flash and the response stays original`,
    (delay) =>
      reader(width, async (page, gate) => {
        await page.clock.install()
        if (!delay) gate.open()
        const response = await page.goto(url('sky'))
        await gate.asked()
        expect(gate.requests).toEqual([[prose, label]])
        if (delay) {
          await page.clock.runFor(delay)
          expect((await paints(page)).at(-1)?.visible).toEqual([])
          gate.open()
        }
        const frames = await painted(page, literal)
        expect(frames.filter((f) => f.black)).toEqual([])
        const shown = new Set(frames.flatMap((f) => f.visible))
        expect(shown).toEqual(new Set(answer))
        const kept = [
          '星のコード',
          address,
          'Page 3 · press to move the slides to it',
        ]
        expect(new Set(frames.map((f) => f.protected.join('|')))).toEqual(
          new Set([kept.join('|')]),
        )
        expect(await page.locator(piece + ' b').count()).toBe(0)
        await checkSource(page, await response!.text())
      }),
  )
}

test('F50-AC107 F50-AC108 F03-AC229: Given a translated link and a page image, When pressing each, Then both still navigate to the original destinations', () =>
  reader(390, async (page, gate) => {
    await page.goto(url('sky'))
    const link = page.locator('.article-text a:has(strong)')
    expect(await link.getAttribute('href')).toBe(target)
    gate.open()
    await painted(page, literal)
    expect(await link.textContent()).toBe(answer[1])
    expect(await link.getAttribute('href')).toBe(target)
    await page.locator('[data-article-jump="3"]').click()
    await expect.poll(() => new URL(page.url()).pathname).toBe('/@owner/sky/3')
    await link.click()
    await page.waitForURL(target)
  }))

test('F50-AC107: Given an excluded subtree, When nearby prose changes, Then the excluded original is never marked or sent', () =>
  reader(1280, async (page, gate) => {
    await page.goto(url('excluded'))
    const kept = page.locator('.article-text [translate="no"]')
    expect(await kept.count()).toBe(1)
    expect(await kept.innerHTML()).toBe('固有名')
    await gate.asked()
    expect(gate.requests).toEqual([[prose]])
    gate.open([literal])
    await painted(page, literal)
    expect(await kept.innerHTML()).toBe('固有名')
  }))

test('F50-AC109: Given a distant article, When scrolling to one screen before it, Then exactly one article request starts before it is visible', () =>
  reader(390, async (page, gate) => {
    // Make space before the article before hydration can measure it.
    await page.addInitScript(() => {
      if (window !== top) return
      const observer = new MutationObserver(() => {
        const section = document.querySelector<HTMLElement>('.viewer-article')
        if (!section) return
        section.style.marginTop = '240vh'
        observer.disconnect()
      })
      observer.observe(document, { childList: true, subtree: true })
    })
    await page.goto(url('sky'))
    await translatedButton(page)
    const article = page.locator(root)
    await page.locator(root + ':not([data-translation-hold])').waitFor()
    const distance = () =>
      article.evaluate((el) => el.getBoundingClientRect().top / innerHeight)
    expect(await distance()).toBeGreaterThan(2)
    expect(gate.requests).toEqual([])
    await article.evaluate((el) => {
      window.scrollBy(0, el.getBoundingClientRect().top - 1.5 * innerHeight)
    })
    await gate.asked()
    expect(await distance()).toBeGreaterThan(1)
    expect(await distance()).toBeLessThanOrEqual(2)
    gate.open()
    await painted(page, literal)
    await article.scrollIntoViewIfNeeded()
    await translatedButton(page)
    expect(gate.requests).toEqual([[prose, label]])
  }))

async function unmarked(page: Page, text: string) {
  await pageReady(page)
  const article = page.locator(root)
  await article.waitFor()
  expect((await article.textContent())?.trim()).toBe(text)
  expect(await page.locator(piece).count()).toBe(0)
  expect(await article.getAttribute('data-article-translation')).toBeNull()
  expect(await article.getAttribute('data-translation-hold')).toBeNull()
}

test('F26-AC2 F26-AC3 F50-AC106: Given a draft, When a reader opens it and its author views and previews it, Then only the author sees it and no article request or marks appear', () =>
  reader(390, async (page, gate) => {
    await page.goto(url('draft'))
    await translatedButton(page)
    expect(await page.locator(root).count()).toBe(0)
    const cookie = await signIn(testEnv({ DB: db } as Env))
    const [name, value] = cookie.split('=')
    expect(name).toBe('__Host-slide_owner')
    await page
      .context()
      .addCookies([{ name, value, url: TEST_ORIGIN + '/', secure: true }])
    await page.goto(url('draft'))
    await unmarked(page, draft)
    await translatedButton(page)
    expect(gate.requests).toEqual([])
    await page.goto(TEST_ORIGIN + '/my/slides/draft/article?lang=en')
    const preview = '保存前の本文'
    await page.locator('textarea[name="body"]').fill(preview)
    await page.locator('button[value="preview"]').click()
    await page.locator('[data-article-preview]').waitFor()
    await unmarked(page, preview)
    expect(gate.requests).toEqual([])
  }))

test('F50-AC109 F50-AC110: Given two long paragraphs separated by code, When the reader approaches the second, Then only nearby batches are requested and translated', () =>
  reader(1280, async (page, gate) => {
    await page.goto(url('lengthy'))
    await gate.asked()
    const first = Array<string>(5).fill('空'.repeat(200))
    const second = Array<string>(5).fill('星'.repeat(200))
    const words = ['One', 'Two', 'Three', 'Four', 'Five']
    const paragraphs = page.locator(root + ' p')
    gate.open(words)
    await expect
      .poll(() => paragraphs.first().textContent())
      .toBe(words.join(' '))
    const last = paragraphs.last()
    expect(await last.textContent()).toBe(second.join(''))
    expect(
      await last.evaluate(
        (el) => el.getBoundingClientRect().top > 2 * innerHeight,
      ),
    ).toBe(true)
    expect(gate.requests).toEqual([first])
    await last.scrollIntoViewIfNeeded()
    await expect.poll(() => last.textContent()).toBe(words.join(' '))
    expect(gate.requests).toEqual([first, second])
  }))

test('F50-AC112 F50-AC113: Given a slow translation, When four seconds pass, Then the original appears until a late answer replaces it without hiding it again', () =>
  reader(390, async (page, gate) => {
    await page.clock.install()
    await page.goto(url('sky'))
    await gate.asked()
    expect(await page.locator(root).getAttribute('data-translation-hold')).toBe(
      '',
    )
    await page.clock.fastForward(4001)
    const before = await painted(page, prose)
    gate.open()
    const after = await painted(page, literal)
    expect(
      after.slice(before.length - 1).every((f) => f.visible.length === 2),
    ).toBe(true)
  }))

test('F50-AC114: Given a held article, When the request fails, Then the original returns before the deadline', () =>
  reader(390, async (page, gate) => {
    await page.clock.install({ time: 0 })
    await page.clock.pauseAt(new Date(60_000))
    await page.goto(url('sky'))
    await gate.asked()
    const article = page.locator(root)
    expect(await article.getAttribute('data-translation-hold')).toBe('')
    gate.open(null)
    await expect
      .poll(() => article.getAttribute('data-translation-hold'))
      .toBeNull()
    expect(await page.locator(piece).allTextContents()).toEqual([prose, label])
    expect(
      await page
        .locator(piece)
        .first()
        .evaluate((el) => getComputedStyle(el).opacity),
    ).toBe('1')
  }))

test('F50-AC112: Given blocked application scripts, When the four-second CSS hold ends, Then the original is visible without client cleanup', () =>
  reader(1280, async (page, gate) => {
    await page.route('**/*', (route) =>
      route.request().resourceType() === 'script'
        ? route.abort()
        : route.fallback(),
    )
    await page.goto(url('sky'))
    await stylesApplied(page)
    const timing = await page
      .locator(piece)
      .first()
      .evaluate((el) => ({
        opacity: getComputedStyle(el).opacity,
        end: el
          .getAnimations()
          .find(
            (a) =>
              a instanceof CSSAnimation &&
              a.animationName === 'translation-hold-release',
          )
          ?.effect?.getComputedTiming().endTime,
      }))
    expect(timing).toEqual({ opacity: '0', end: 4000 })
    await painted(page, prose)
    expect(await page.locator(root).getAttribute('data-translation-hold')).toBe(
      '',
    )
    expect(gate.requests).toEqual([])
  }))

test('F50-AC116 F50-AC117 F50-AC118: Given a translated article, When choosing original and reselecting translation in vertical reading, Then the same article returns without another request', () =>
  reader(390, async (page, gate) => {
    gate.open()
    await page.goto(url('sky'))
    await painted(page, literal)
    const mark = await translatedButton(page)
    await mark.click()
    await painted(page, prose)
    expect(await page.locator(piece).allTextContents()).toEqual([prose, label])
    await openReading(page, 4)
    await page
      .locator('.reading-screen')
      .getByRole('button', { name: 'Automatic translation' })
      .click()
    await page.locator('.reading-back').click()
    await page.locator('.reading-screen').waitFor({ state: 'hidden' })
    await painted(page, literal)
    expect(gate.requests).toEqual([[prose, label]])
  }))

function watchLayout() {
  const elements = [
    '#deck',
    '.viewer-page-controls',
    '[data-translation-mark]',
    '.viewer-page-controls',
    '.viewer-title',
    '.stage',
    '.viewer-title h1',
    '.viewer-description',
    '.article-text',
  ].map((selector) => document.querySelector(selector)!)
  const bounds = () => elements.map((el) => el.getBoundingClientRect())
  const initial = bounds()
  const movement = initial.map(() => 0)
  let active = true
  function tick() {
    bounds().forEach(({ x, y, width, height }, i) => {
      movement[i] = Math.max(
        movement[i],
        Math.abs(x - initial[i].x),
        Math.abs(y - initial[i].y),
        ...(i === elements.length - 1
          ? []
          : [
              Math.abs(width - initial[i].width),
              Math.abs(height - initial[i].height),
            ]),
      )
    })
    if (active) requestAnimationFrame(tick)
  }
  tick()
  return () => {
    active = false
    tick()
    return {
      movement,
      growth: bounds().at(-1)!.height - initial.at(-1)!.height,
    }
  }
}

for (const width of [390, 1280]) {
  test.each(['one line', 'more lines'])(
    `F50-AC119: Given a ${width}px viewer, When the translation takes %s, Then positions above the article stay fixed`,
    (kind) =>
      reader(width, async (page, gate) => {
        await page.goto(url('layout'))
        await gate.asked()
        await stylesApplied(page)
        await translatedButton(page)
        await expect
          .poll(() => page.locator('.viewer-description').textContent())
          .toBe('Winter sky')
        await page.evaluate(async () => {
          await document.fonts.ready
        })
        const stop = await page.evaluateHandle(watchLayout)
        const text =
          kind === 'one line' ? 'Moon' : 'Look at the moon. '.repeat(18).trim()
        gate.open([text])
        await painted(page, text)
        const result = await stop.evaluate((finish) => finish())
        if (kind === 'one line') {
          expect(result.growth).toBe(0)
          expect(result.movement).toEqual(Array(9).fill(0))
        } else {
          console.log('F50-AC119', { width, ...result })
          expect(result.growth).toBeGreaterThan(0)
          expect(result.movement.slice(0, -1)).toEqual(Array(8).fill(0))
        }
      }),
  )
}
