import type { Page } from 'playwright'
import { expect, test, vi } from 'vitest'
import { pageScript } from '../pages/script'
import { openTestBrowser } from '../test-open-browser'
import { shotFrame, type ShotFrame } from './shot-frame'
import { askFrame, readFrame } from './shot-frame-routes'
import { shootOpenFrame } from './translated-shot-routes'

const viewer = 'https://viewer.example'
const deck = 'https://deck.example'
const caps = { maxSentences: 2, maxSentenceChars: 20, maxTotalChars: 30 }

const limits = { caps } as Parameters<typeof shootOpenFrame>[2]['limits']
const failed = { kind: 'unavailable', reason: 'failed' }
const cover = shotFrame(viewer, deck, { kind: 'cover', deploymentId: 'deck' })!
const other = 'https://other.example'

async function openParent(page: Page, frame: ShotFrame) {
  await page.route(
    frame.url,
    (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: { 'content-security-policy': frame.csp },
        body: frame.body,
      }),
    { times: 1 },
  )
  await page.goto(frame.url)
}

test('F50-AC169 Given a sandboxed deck, When asking for the cover and numbered pages, Then the iframe script returns only matching sentences', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage()
    const contentType = 'text/html; charset=utf-8'
    await page.route(deck + '/**', (route) =>
      route.fulfill({
        contentType,
        body: `<!doctype html><script>${pageScript(viewer)}</script>
          <section>表紙</section><section>本文</section>
          <script>
            if (location.hash === '#3') history.replaceState(null, '', '#2')
            const second = location.hash === '#2'
            document.querySelectorAll('section')[second ? 0 : 1].hidden = true
          </script>`,
      }),
    )
    const deploymentId = 'deck'
    async function read(number?: number) {
      const frame = shotFrame(
        viewer,
        deck,
        number === undefined
          ? { kind: 'cover', deploymentId }
          : { kind: 'page', deploymentId, page: number },
      )!
      await openParent(page, frame)
      return readFrame(frame, caps, 'en', (question) =>
        page.evaluate(askFrame, question),
      )
    }
    expect(await read()).toMatchObject({ kind: 'texts', texts: ['表紙'] })
    expect(await read(2)).toMatchObject({
      kind: 'texts',
      texts: ['本文'],
      total: 2,
    })
    expect(await read(3)).toEqual({ ...failed, total: 2 })
  } finally {
    await browser.close()
  }
})

test('F50-AC169 F50-AC242 F50-AC190 Given two slides, When the second is translated and captured, Then its JPEG is returned and markup stays literal', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 720 },
    })
    const frame = shotFrame(viewer, deck, {
      kind: 'page',
      deploymentId: 'deck',
      page: 2,
    })!
    await page.route(deck + '/**', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><script>${pageScript(viewer)}</script>
          <section hidden>表紙</section><section style="font-size:40px">本文</section>`,
      }),
    )
    await openParent(page, frame)
    const text = 'Body <img src=x onerror="document.body.remove()">'
    const result = await shootOpenFrame(
      page as unknown as Parameters<typeof shootOpenFrame>[0],
      frame,
      {
        language: 'en',
        limits,
        translate: async (texts) => {
          expect(texts).toEqual(['本文'])
          return { kind: 'translated', texts: [text] }
        },
        waitUntil: () => {},
      },
      () => false,
    )
    expect(result.kind).toBe('shot')
    if (result.kind === 'shot')
      expect([...result.bytes.slice(0, 3)]).toEqual([255, 216, 255])
    const slide = page.frameLocator('iframe').locator('section:visible')
    expect(await slide.innerText()).toBe(text)
    expect(await slide.locator('img').count()).toBe(0)
  } finally {
    await browser.close()
  }
})

test('F50-AC190 Given an applied translation, When the deck changes pages before capture, Then the check fails without a screenshot', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage()
    await page.route(deck + '/', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><script>${pageScript(viewer)}</script>
          <section>表紙</section><section hidden>本文</section>
          <script>
            addEventListener('message', ({ data }) => {
              if (data.type !== 'slide:translation') return
              history.replaceState(null, '', '#2')
            })
          </script>`,
      }),
    )
    await openParent(page, cover)
    const evaluate = vi.spyOn(page, 'evaluate')
    const screenshot = vi.spyOn(page, 'screenshot')
    const result = await shootOpenFrame(
      page as unknown as Parameters<typeof shootOpenFrame>[0],
      cover,
      {
        language: 'en',
        limits,
        translate: async () => ({ kind: 'translated', texts: ['Cover'] }),
        waitUntil: () => {},
      },
      () => false,
    )
    expect(evaluate).toHaveBeenLastCalledWith(
      askFrame,
      expect.objectContaining({ phase: 'check' }),
    )
    const slide = page.frameLocator('iframe').locator('section:visible')
    expect(await slide.innerText()).toBe('Cover')
    expect(page.frames()[1].url()).toBe(deck + '/#2')
    expect(result).toEqual({ ...failed, total: 2 })
    expect(screenshot).not.toHaveBeenCalled()
  } finally {
    await browser.close()
  }
})

test('F50-AC248 Given the parent CSP, When a foreign iframe is added, Then frame-src blocks it before loading', async () => {
  const browser = await openTestBrowser()
  try {
    const page = await browser.newPage()
    const requests: string[] = []
    await page.route(other + '/**', (route) => {
      requests.push(route.request().url())
      return route.fulfill({ contentType: 'text/html', body: 'foreign' })
    })
    await page.route(deck + '/**', (route) =>
      route.fulfill({ contentType: 'text/html', body: 'deck' }),
    )
    await openParent(page, cover)
    const blocked = await page.evaluate((src) => {
      return new Promise<string>((resolve) => {
        document.addEventListener('securitypolicyviolation', (event) => {
          if (event.effectiveDirective === 'frame-src')
            resolve(event.blockedURI)
        })
        const frame = document.createElement('iframe')
        frame.src = src
        document.body.appendChild(frame)
      })
    }, other + '/')
    expect(new URL(blocked).origin).toBe(other)
    expect(requests).toEqual([])
    expect(page.frames().map((frame) => frame.url())).not.toContain(other + '/')
  } finally {
    await browser.close()
  }
})

test.each(['early', 'nested', 'foreign'])(
  'F50-AC169 Given a forged reply (%s), When asking the deck for text, Then only the real page change is reported and text is unavailable',
  async (mode) => {
    const browser = await openTestBrowser()
    try {
      const page = await browser.newPage()
      const nested = (mode === 'foreign' ? other : deck) + '/nested'
      const contentType = 'text/html; charset=utf-8'
      await page.route(nested, (route) =>
        route.fulfill({
          contentType,
          body: `<script>
            onmessage = ({ data }) => {
              top.postMessage({ type: 'slide:page', page: 2 }, '*')
              top.postMessage({ type: 'slide:text', page: 1, id: data.id, texts: ['偽'] }, '*')
            }
          </script>`,
        }),
      )
      await page.route(deck + '/', (route) =>
        route.fulfill({
          contentType,
          body: `<iframe src="${nested}"></iframe><script>
            const early = ${mode === 'early'}
            const report = page => top.postMessage({ type: 'slide:page', page }, '*')
            onmessage = ({ data }) => {
              if (data.type === 'slide:page-request') {
                if (early) top.postMessage({ type: 'slide:text', page: 1, id: 'early', texts: ['偽'] }, '*')
                report(1)
              }
              if (data.type === 'slide:text-request') {
                if (early) report(3)
                else frames[0].postMessage(data, '*')
              }
              if (data === 'sent') report(3)
            }
          </script>`,
        }),
      )
      await openParent(page, cover)
      // End the request only after the forged text has reached the top document.
      await page.evaluate(() => {
        window.addEventListener('message', (event) => {
          if (event.data?.type === 'slide:text' && event.data.id !== 'early')
            window.frames[0].postMessage('sent', '*')
        })
      })
      const replies: unknown[] = []
      const result = await readFrame(cover, caps, 'en', async (question) => {
        const reply = await page.evaluate(askFrame, question)
        replies.push(reply.data)
        return reply
      })
      expect(replies).toMatchObject([
        { type: 'slide:page', page: 1 },
        { type: 'slide:page', page: 3 },
      ])
      expect(result).toEqual(failed)
    } finally {
      await browser.close()
    }
  },
)

test.each([
  ['count', "Array(10000).fill('文')"],
  ['sentence length', "['文'.repeat(100000)]"],
  ['total length', "['文'.repeat(20), '文'.repeat(11)]"],
])(
  'F50-AC243 F50-AC250 Given excessive %s, When the deck replies, Then only excess count is conclusive and no text crosses the boundary',
  async (mode, expression) => {
    const browser = await openTestBrowser()
    try {
      const page = await browser.newPage()
      await page.route(deck + '/', (route) =>
        route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<script>
            onmessage = ({ data }) => {
              const type = data.id ? 'slide:text' : 'slide:page'
              top.postMessage({
                type, id: data.id, page: 1, total: 4, texts: ${expression}, extra: 'x'.repeat(100000)
              }, '*')
            }
          </script>`,
        }),
      )
      await openParent(page, cover)
      const replies: unknown[] = []
      const result = await readFrame(cover, caps, 'en', async (question) => {
        const reply = await page.evaluate(askFrame, question)
        replies.push(reply.data)
        return reply
      })
      expect(replies).toEqual([
        { type: 'slide:page', id: null, page: 1, total: 4, texts: null },
        {
          type: 'slide:text',
          id: expect.any(String),
          page: 1,
          texts: mode === 'count' ? 'too-many' : null,
        },
      ])
      expect(result).toEqual(
        mode === 'count'
          ? { kind: 'not-needed', reason: 'too-many', total: 4 }
          : { ...failed, total: 4 },
      )
    } finally {
      await browser.close()
    }
  },
)
