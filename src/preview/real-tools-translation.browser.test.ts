import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Page } from 'playwright'
import { expect, test, vi } from 'vitest'
import { TEST_ORIGIN } from '../publication/test-support'
import { modelLines, readModelInput } from '../translations/test-model'
import { pressInDeck, realTools } from './test-real-tools'
import { SLIDEV, SURAIDO, TOOLS, TOOLS_DIR } from './test-tool-output'

const { env, withPage } = await realTools([
  'suraido',
  'suraido-plain',
  'revealjs',
  'revealjs-vertical',
  'slidev',
  'marp',
  'peitho',
])

async function exchangeText(
  page: Page,
  message:
    | { type: 'slide:text-request'; page?: number }
    | { type: 'slide:translation'; texts: string[] },
) {
  return page
    .locator('iframe#deck')
    .evaluate((frame: HTMLIFrameElement, message) => {
      const target = frame.contentWindow!
      const origin = new URL(frame.src).origin
      const id = 'third-page'
      const reply =
        message.type === 'slide:text-request'
          ? 'slide:text'
          : 'slide:translated'
      return new Promise<unknown>((resolve) => {
        const receive = (event: MessageEvent) => {
          if (
            event.source !== target ||
            event.origin !== origin ||
            event.data?.id !== id ||
            event.data?.type !== reply
          )
            return
          window.removeEventListener('message', receive)
          resolve(event.data)
        }
        window.addEventListener('message', receive)
        target.postMessage({ ...message, id }, origin)
      })
    }, message)
}

test.each([
  ...SURAIDO.map(({ slug }) => [slug, '#root > .deck']),
  // How reveal.js is started (its hash, its fragments) changes nothing in how
  // the text of the slide on show is read; a column of slides may.
  ...['revealjs', 'revealjs-vertical'].map((slug) => [
    slug,
    '.reveal .slides section.present',
  ]),
  ...SLIDEV.map(({ slug }) => [slug, '.slidev-page[data-slidev-no="3"]']),
  ...TOOLS.filter(({ slug }) => slug === 'marp').map(({ slug, shown }) => [
    slug,
    shown,
  ]),
])(
  "F50-AC7 F50-AC8: Given the real output of %s open at page 3, When the viewer asks for the text and hands a translation back, Then only the third page's sentences are asked for and replaced",
  async (slug, shown) => {
    await withPage(async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/${slug}/3`)
      const current = page.frameLocator('iframe#deck').locator(shown).last()
      await expect
        .poll(() => current.innerText(), { timeout: 20000 })
        .toMatch(/charlie/i)
      const reply = await exchangeText(page, { type: 'slide:text-request' })
      expect(reply).toMatchObject({ page: 3, texts: expect.any(Array) })
      const { texts } = reply as { texts: string[] }
      const words = texts.join(' ')
      expect(words).toContain('charlie')
      expect(words).not.toMatch(/alpha|bravo|delta|echo/)
      await exchangeText(page, {
        type: 'slide:translation',
        texts: texts.map((text) => 'EN ' + text),
      })
      expect(await current.innerText()).toMatch(/EN [^\n]*charlie/i)
    })
  },
  60000,
)

test('F50-AC8: Given the real output of suraido showing its overview of every slide, When the viewer asks for the text, Then no sentence is sent', async () => {
  await withPage(async (page) => {
    await page.goto(`${TEST_ORIGIN}/@owner/suraido/3`)
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => deck.locator('.deck').innerText(), { timeout: 20000 })
      .toMatch(/charlie/i)
    // A key pressed while the page settles can be lost (#1304, #1349). One
    // that arrives opens the overview before the press returns: suraido
    // renders it in its key handler. So the key is pressed again only while
    // no overview shows, and a second press never closes it.
    const overviews = () => deck.locator('.overview').count()
    await expect
      .poll(
        async () => {
          if ((await overviews()) === 0) await pressInDeck(page, 'o')
          return overviews()
        },
        { timeout: 20000 },
      )
      .toBeGreaterThan(0)
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ texts: [] })
  })
}, 60000)

test('F50-AC34 F50-AC66: Given peitho still fetching its manifest, When asked for page 3, Then the first reply contains its heading', async () => {
  await withPage(async (page) => {
    let release!: () => void
    const ready = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/manifest.json', async (route) => {
      await ready
      await route.fallback()
    })
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const canvas = page.frameLocator('iframe#deck').locator('#peitho-canvas')
    await canvas.evaluate((element) => {
      window.addEventListener('message', (event) => {
        if (
          event.data?.type === 'slide:text-request' &&
          event.data.id === 'third-page'
        )
          element.setAttribute('data-requested', '')
      })
    })
    const reply = exchangeText(page, { type: 'slide:text-request' })
    try {
      await expect.poll(() => canvas.getAttribute('data-requested')).toBe('')
      expect(await canvas.locator('section.peitho-slide').count()).toBe(0)
    } finally {
      release()
    }
    expect(await reply).toMatchObject({
      page: 3,
      texts: ['三ページ目 charlie'],
    })
  })
}, 60000)

test('F50-AC66 F50-AC68 F50-AC69: Given real peitho translated on page 3, When turning to page 4 and back, Then each new section stays masked until translated and returns only its own original', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const deck = page.frameLocator('iframe#deck')
    const heading = deck.locator('#peitho-canvas section.peitho-slide h1')
    for (const [number, text, key] of [
      [3, '三ページ目 charlie', null],
      [4, '四ページ目 delta', 'ArrowRight'],
      [3, '三ページ目 charlie', 'ArrowLeft'],
    ] as const) {
      if (key) {
        await deck
          .locator('body')
          .dispatchEvent('keydown', { key, bubbles: true })
        // A late reply to the previous request must not unmask the new section.
        await page
          .locator('iframe#deck')
          .evaluate((frame: HTMLIFrameElement) => {
            frame.contentWindow!.postMessage(
              { type: 'slide:translation', id: 'third-page', texts: ['Late'] },
              new URL(frame.src).origin,
            )
          })
      }
      expect(await heading.innerText()).toBe(text)
      expect(
        await exchangeText(page, { type: 'slide:text-request' }),
      ).toMatchObject({
        page: number,
        texts: [text],
      })
      if (key) {
        expect(await heading.evaluate((el) => getComputedStyle(el).color)).toBe(
          'rgba(0, 0, 0, 0)',
        )
      }
      await exchangeText(page, {
        type: 'slide:translation',
        texts: ['EN ' + text],
      })
      expect(await heading.innerText()).toBe('EN ' + text)
      expect(
        await deck.locator('style[data-slide-translation-mask]').count(),
      ).toBe(0)
    }
  })
}, 60000)

test('F50-AC65 F50-AC67: Given body text, a table and excluded content in a mounted peitho section, When asked for sentences, Then only the current heading, body and table are returned', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const section = page
      .frameLocator('iframe#deck')
      .locator('#peitho-canvas section.peitho-slide')
    await section.evaluate((el) => {
      el.removeAttribute('data-empty-slots')
      el.querySelector('.body')!.innerHTML =
        '<p>Body</p><aside class="peitho-footnotes">Notes</aside><table><tr><td>Cell</td></tr></table><svg><foreignObject><div>Diagram</div></foreignObject></svg><img alt="Image">'
      el.querySelector('figure.code')!.textContent = 'Code'
      el.querySelector('.footnotes')!.textContent = 'Footnote'
    })
    expect(
      await exchangeText(page, { type: 'slide:text-request', page: 6 }),
    ).toMatchObject({ page: 6, texts: [] })
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({
      page: 3,
      texts: ['三ページ目 charlie', 'Body', 'Cell'],
    })
  })
}, 60000)

test('F50-AC34 F50-AC66: Given a mounted peitho section that no record names, When the viewer asks for the text, Then no sentence is sent and the answer is not held back', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const section = page
      .frameLocator('iframe#deck')
      .locator('#peitho-canvas section.peitho-slide')
    await section.evaluate((el) => el.setAttribute('data-slide-key', 'other'))
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ page: 3, texts: [] })
  })
}, 60000)

test('F50-AC70 F50-AC71: Given real peitho on page 3, When the pages ahead are asked for, Then the files of those pages answer with the sentences shown there, and a page past the end with none', async () => {
  await withPage(async (page) => {
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const deck = page.frameLocator('iframe#deck')
    await expect
      .poll(() => deck.locator('#peitho-canvas h1').innerText(), {
        timeout: 20000,
      })
      .toContain('charlie')
    const ahead: Record<number, unknown> = {}
    for (const asked of [4, 5, 6]) {
      ahead[asked] = await exchangeText(page, {
        type: 'slide:text-request',
        page: asked,
      })
    }
    expect(ahead[4]).toMatchObject({ page: 4, texts: ['四ページ目 delta'] })
    expect(ahead[5]).toMatchObject({ page: 5, texts: ['五ページ目 echo'] })
    expect(ahead[6]).toMatchObject({ page: 6, texts: [] })
    // The sentences read ahead are the ones shown when the reader gets there.
    await page.goto(TEST_ORIGIN + '/@owner/peitho/4')
    await expect
      .poll(() => deck.locator('#peitho-canvas h1').innerText(), {
        timeout: 20000,
      })
      .toContain('delta')
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ page: 4, texts: ['四ページ目 delta'] })
  })
}, 60000)

test('F50-AC60 F50-AC61 F50-AC70 F50-AC71: Given real peitho and an English reader, When page 3 is translated and the reader turns to page 4, Then pages 4 and 5 were translated ahead from their own files and turning asks the model for nothing more', async () => {
  // A model stand-in that marks each sentence it is given.
  const run = vi.fn(
    async (
      _model: string,
      input: { messages: { role: string; content: string }[] },
    ) => {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'ja', (text) => '<b>EN</b> ' + text)
      return { choices: [{ message: { content } }] }
    },
  )
  const translating = {
    ...env,
    TRANSLATION_LIMITS: {
      uncheckedSentencesAccepted: true,
      monthlyBudgetUnits: 1000,
      authorMonthlyBudgetUnits: 1000,
      unitsPerMillionChars: 100,
      authorWindowSeconds: 3600,
      authorPagesPerWindow: 100,
      maxSentences: 50,
      maxSentenceChars: 200,
      maxTotalChars: 2000,
    },
    AI: { run },
  } as unknown as Env
  const asked = () =>
    run.mock.calls.flatMap(([, input]) =>
      readModelInput(input.messages).pages.flatMap(({ texts }) => texts),
    )
  await withPage(
    async (page) => {
      await page.goto(`${TEST_ORIGIN}/@owner/peitho/3?lang=en`)
      const deck = page.frameLocator('iframe#deck')
      const heading = deck.locator('#peitho-canvas h1')
      await expect
        .poll(() => heading.textContent(), { timeout: 20000 })
        .toBe('<b>EN</b> 三ページ目 charlie')
      await expect
        .poll(() => [...asked()].sort(), { timeout: 20000 })
        .toEqual(['三ページ目 charlie', '五ページ目 echo', '四ページ目 delta'])
      const calls = run.mock.calls.length
      await deck
        .locator('body')
        .dispatchEvent('keydown', { key: 'ArrowRight', bubbles: true })
      await expect
        .poll(() => heading.textContent(), { timeout: 20000 })
        .toBe('<b>EN</b> 四ページ目 delta')
      expect(run).toHaveBeenCalledTimes(calls)
    },
    undefined,
    translating,
  )
}, 60000)

test('F50-AC70: Given a peitho page file with hidden elements, When the page ahead is asked for, Then hidden text is left out, as it is when the page shows', async () => {
  const delta = (
    await readFile(join(TOOLS_DIR, 'peitho/dist/slides/003-delta.html'), 'utf8')
  ).replace(
    '</section>',
    '<p>Shown</p><p hidden>Hidden</p><p style="color: red; display: none">Gone</p></section>',
  )
  await withPage(async (page) => {
    await page.route('**/slides/003-delta.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: delta }),
    )
    await page.goto(TEST_ORIGIN + '/@owner/peitho/3')
    const deck = page.frameLocator('iframe#deck')
    const heading = deck.locator('#peitho-canvas h1')
    await expect
      .poll(() => heading.innerText(), { timeout: 20000 })
      .toContain('charlie')
    expect(
      await exchangeText(page, { type: 'slide:text-request', page: 4 }),
    ).toMatchObject({ page: 4, texts: ['四ページ目 delta', 'Shown'] })
    await page.goto(TEST_ORIGIN + '/@owner/peitho/4')
    await expect
      .poll(() => heading.innerText(), { timeout: 20000 })
      .toContain('delta')
    expect(
      await exchangeText(page, { type: 'slide:text-request' }),
    ).toMatchObject({ page: 4, texts: ['四ページ目 delta', 'Shown'] })
  })
}, 60000)
