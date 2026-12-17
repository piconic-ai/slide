import type { BrowserContext, Page } from 'playwright'
import { expect, test } from 'vitest'
import { TEST_ORIGIN } from '../publication/test-support'
import { getPlatformProxy } from '../test-platform'
import {
  modelLines,
  modelStream,
  readModelInput,
} from '../translations/test-model'

const title = '海辺の散歩'
const first = ['朝の浜辺', '白い貝殻']
const second = ['夕方の波', '赤い夕日']
const translated = (text: string) => '<b>EN</b> ' + text
const notice = 'Auto-translated from Japanese'
const waiting = 'Translating…'

function heading([left, right]: string[], destination: number) {
  return `<span onclick="location.hash='#${destination}'">${left}</span><span>${right}</span>`
}

async function streaming(environment: Env): Promise<Env> {
  const flag = await getPlatformProxy<Pick<Env, 'TRANSLATION_STREAM'>>({
    persist: false,
    worker: { env: { TRANSLATION_STREAM: { type: 'text', value: 'on' } } },
  })
  try {
    const run = async (
      _model: string,
      input: {
        messages: { role: string; content: string }[]
        stream?: boolean
      },
    ) => {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'ja', translated)
      if (input.stream) return modelStream(content)
      return { choices: [{ message: { content } }] }
    }
    return {
      ...environment,
      TRANSLATION_STREAM: flag.env.TRANSLATION_STREAM,
      AI: new Proxy(environment.AI, {
        get: (target, key) => (key === 'run' ? run : Reflect.get(target, key)),
      }),
    }
  } finally {
    await flag.dispose()
  }
}

type Layout = {
  boxes: number[][]
  path: string
  label: string
  button: boolean
}
type Paint = {
  opacity: string
  filter: string
  transitionDuration: string
  visibility: string
  color: string
  fill: string
  text: boolean
}
type Samples = {
  layouts: Layout[]
  pairs: string[][]
  paint: Paint[]
  defects: string[]
}

declare global {
  interface Window {
    streamSamples: Samples
  }
}

// Install before navigation so hydration cannot hide a flash in either document.
function watchFrames() {
  const samples: Samples = { layouts: [], pairs: [], paint: [], defects: [] }
  window.streamSamples = samples
  const { layouts, pairs, defects, paint } = samples
  function record(element: Element, text = false) {
    const style = getComputedStyle(element)
    const { opacity, filter, transitionDuration, visibility, color } = style
    const fill = style.getPropertyValue('-webkit-text-fill-color')
    paint.push({
      opacity,
      filter,
      transitionDuration,
      visibility,
      color,
      fill,
      text,
    })
  }
  function box(element: Element) {
    const { x, y, width, height } = element.getBoundingClientRect()
    if (!width || !height) defects.push('Empty ' + element.tagName)
    return [x, y, width, height]
  }
  function parentFrame() {
    const deck = document.querySelector('iframe#deck')
    const nav = document.querySelector('.viewer-nav')
    const row = document.querySelector(
      '[data-viewer-translation] .viewer-notice',
    )
    if (deck) record(deck)
    if (!deck || !nav || !row || getComputedStyle(row).display !== 'flex') {
      if (layouts.length) defects.push('Missing viewer layout')
      return
    }
    const button = row.querySelector('button')
    layouts.push({
      boxes: [deck, nav, row].map(box),
      path: location.pathname,
      label:
        getComputedStyle(row).visibility === 'visible'
          ? (row.querySelector('span')?.textContent ?? '')
          : '',
      button:
        !!button?.getClientRects().length &&
        getComputedStyle(button).visibility === 'visible',
    })
  }
  function childFrame() {
    const id = location.hash === '#2' ? '2' : '1'
    const heading = document.querySelector(`section[id="${id}"] h1`)
    if (!heading && !pairs.length) return
    const spans = Array.from(heading?.querySelectorAll('span') ?? [])
    if (document.querySelector('[data-slide-translation-mask]'))
      defects.push('Mask')
    for (let node = heading; node; node = node.parentElement) record(node)
    for (const span of spans) {
      record(span, true)
      box(span)
      if (span.childElementCount) defects.push('Parsed translation markup')
    }
    const pair = spans.map((span) => span.textContent ?? '')
    if (heading?.textContent !== pair.join('')) defects.push('Extra text')
    pairs.push(pair)
  }
  function sample() {
    if (window === top) parentFrame()
    else childFrame()
    requestAnimationFrame(sample)
  }
  requestAnimationFrame(sample)
}

function checkFrames({ defects, paint }: Samples) {
  expect(defects).toEqual([])
  expect(paint.length).toBeGreaterThan(0)
  expect(
    paint.find(
      (p) =>
        p.opacity !== '1' ||
        p.filter !== 'none' ||
        p.visibility !== 'visible' ||
        p.transitionDuration.split(',').some((v) => parseFloat(v) !== 0) ||
        (p.text &&
          (p.color !== 'rgb(0, 0, 0)' || (p.fill && p.fill !== p.color))),
    ),
  ).toBeUndefined()
}

type Watch = (body: Element, original: string) => void

async function readPages(page: Page, watchOriginal: Watch) {
  const gates = [Promise.withResolvers<void>(), Promise.withResolvers<void>()]
  const streams: unknown[] = []
  const legacy: unknown[] = []
  const path = '/@owner/stream-turn'
  const frame = page.frameLocator('iframe#deck')
  const body = frame.locator('body')
  const row = page.locator('[data-viewer-translation] .viewer-notice')
  const button = row.getByRole('button', { name: 'Show original', exact: true })
  const sequence: string[][] = []
  const observed = () =>
    body.evaluate(() =>
      window.streamSamples.pairs.filter(
        (value, i, all) => JSON.stringify(value) !== JSON.stringify(all[i - 1]),
      ),
    )
  async function observe(pair: string[]) {
    sequence.push(pair)
    await expect.poll(observed).toEqual(sequence)
  }
  async function line(at: string, label: string) {
    await row.getByText(label, { exact: true }).waitFor()
    await button.waitFor({ state: label === waiting ? 'hidden' : 'visible' })
    await expect
      .poll(() => page.evaluate(() => window.streamSamples.layouts.at(-1)))
      .toMatchObject({ path: at, label, button: label !== waiting })
  }

  await page.addInitScript(watchFrames)
  await page.route('**/api/public/translations/**', async (route) => {
    const request = route.request()
    if (request.method() === 'POST') {
      if (request.url().endsWith('/stream')) {
        const gate = gates[streams.length]
        streams.push(request.postDataJSON())
        await gate?.promise
      } else legacy.push(request.postDataJSON())
    }
    await route.fallback()
  })
  try {
    await page.goto(TEST_ORIGIN + path + '?lang=en')
    await observe(first)
    expect(await body.evaluate(() => location.origin)).not.toBe(TEST_ORIGIN)
    await expect.poll(() => streams.length).toBe(1)
    await expect
      .poll(() => page.locator('.viewer-title h1').textContent())
      .toBe(translated(title))
    await expect
      .poll(() => page.evaluate(() => window.streamSamples.layouts.length))
      .toBeGreaterThan(0)
    gates[0].resolve()
    await observe(first.map(translated))
    await line(path, notice)

    await body.evaluate(watchOriginal, second.join(''))
    await frame.locator('section[id="1"] span').first().click()
    await observe(second)
    await expect.poll(() => streams.length).toBe(2)
    await line(path + '/2', waiting)
    const count = () => body.evaluate(() => window.streamSamples.pairs.length)
    const before = await count()
    await expect.poll(count).toBeGreaterThan(before)
    expect(await observed()).toEqual(sequence)
    expect(
      await body.evaluate(() => Reflect.get(window, 'originalSeen')),
    ).toContain(second.join(''))
    gates[1].resolve()
    await observe(second.map(translated))
    await line(path + '/2', notice)

    await frame.locator('section[id="2"] span').first().click()
    await observe(first.map(translated))
    await line(path, notice)
    expect(await observed()).toEqual(sequence)
    const parent = await page.evaluate(() => window.streamSamples)
    checkFrames(parent)
    checkFrames(await body.evaluate(() => window.streamSamples))
    const turn = parent.layouts.find((sample) => sample.path === path + '/2')
    expect(turn).toBeDefined()
    expect(turn?.label).not.toBe(waiting)
    const baseline = parent.layouts[0].boxes
    for (const { boxes, label, button } of parent.layouts) {
      expect(boxes).toEqual(baseline)
      if (label === waiting) expect(button).toBe(false)
    }
    expect(legacy).toEqual([{ target: 'en', texts: [title] }])
    expect(streams).toEqual(
      [first, second].map((texts, index) => ({
        target: 'en',
        pages: [{ page: index + 1, texts }],
      })),
    )
  } finally {
    for (const gate of gates) gate.resolve()
  }
}

export function testViewerStream(
  reader: (
    slug: string,
    title: string,
    first: string,
    second: string,
  ) => Promise<{ environment: Env }>,
  watchOriginal: Watch,
  visit: (
    environment: Env,
    use: (context: BrowserContext) => Promise<void>,
  ) => Promise<void>,
) {
  test('F50-AC191 F50-AC192 F50-AC193 F50-AC201 F50-AC202: Given a streaming viewer, When opening, turning and returning, Then readable originals change atomically to translations without moving the frame, navigation or notice', async () => {
    const { environment } = await reader(
      'stream-turn',
      title,
      heading(first, 2),
      // Keep CSS outside the observed heading so its text stays unchanged.
      heading(second, 1) +
        '</h1><style>section[id="2"]:not(:target) h1 {display:none}</style>' +
        '<h1 hidden>',
    )
    await visit(await streaming(environment), async (context) => {
      await context.clearCookies()
      await readPages(await context.newPage(), watchOriginal)
    })
  }, 30000)
}
