import { wordsAtOnce } from '../share/test-slides-first'
import { drizzle } from 'drizzle-orm/d1'
import type { Page } from 'playwright'
import { beforeAll, expect } from 'vitest'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { readingTranslationTests } from '../share/test-reading-translation'
import { encodeEvent } from '../translations/stream-events'
import { keepArticle } from './store'

export const title = 'Sky'
export const label = '次の資料'
export const target = TEST_ORIGIN + '/@owner/destination?lang=en'

declare global {
  interface Window {
    waitForArticlePage: (page: number) => Promise<void>
    articleReplies: Set<number>
    releaseMainText?: () => void
  }
}

// Hold only the main reply. The article frames still exchange real messages.
function articlesFirst() {
  if (window !== top) return
  window.articleReplies = new Set()
  function receive(event: MessageEvent) {
    const { data, origin, source } = event
    if (!source || data?.type !== 'slide:text') return
    const deck = document.querySelector<HTMLIFrameElement>('#deck')
    if (source === deck?.contentWindow) {
      event.stopImmediatePropagation()
      // A load can supersede the first question. Release its latest answer.
      window.releaseMainText = () => {
        removeEventListener('message', receive, true)
        dispatchEvent(new MessageEvent('message', { data, origin, source }))
      }
      return
    }
    const frame = document.querySelector<HTMLIFrameElement>(
      `[data-article-frame-page="${data.page}"] iframe`,
    )
    if (source === frame?.contentWindow && data.texts?.length)
      window.articleReplies.add(data.page)
  }
  addEventListener('message', receive, true)
}

// Playwright fulfills the whole response. Release one SSE record per read.
function gateBody() {
  if (window !== top) return
  const send = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const response = await send(input, init)
    if (!response.url.endsWith('/stream')) return response
    const events = (await response.text()).trimEnd().split('\n\n')
    let cancelled = false
    const body = new ReadableStream({
      cancel() {
        cancelled = true
      },
      async pull(controller) {
        const event = events.shift()
        if (!event) return controller.close()
        const { page } = JSON.parse(event.split('data: ')[1])
        if (page) await window.waitForArticlePage(page)
        if (!cancelled)
          controller.enqueue(new TextEncoder().encode(event + '\n\n'))
      },
    })
    return new Response(body, { headers: response.headers })
  }
}

type Batch = { page: number; texts: string[] }[]
type Visit = {
  page: Page
  streams: Batch[]
  legacy: string[][]
  deliver: (page: number) => void
  translateLink: () => void
  waitForIdle: () => Promise<void>
}

export async function articleReader(stream: boolean) {
  const { db, seedSlides, withReader } = await readingTranslationTests(
    server,
    drizzle,
    'chromium',
    stream,
  )
  const slug = stream ? 'article-stream' : 'article-legacy'
  const viewer = TEST_ORIGIN + '/@owner/' + slug
  beforeAll(async () => {
    await seedSlides('destination', 'Destination', 1)
    await seedSlides(slug, title, 3)
    const link = `[**${label}**](${target})`
    await expect(
      keepArticle(db, {
        deckId: slug,
        body: [link, viewer + '/2', viewer + '/3'].join('\n\n'),
        status: 'published',
        citations: [],
        now: 5,
      }),
    ).resolves.toBe('kept')
  })

  return async (use: (visit: Visit) => Promise<void>, holdMain = false) => {
    const gates = [1, 2, 3].map(() => Promise.withResolvers<void>())
    const link = Promise.withResolvers<void>()
    const streams: Batch[] = []
    const legacy: string[][] = []
    const deliver = (n: number) => gates[n - 1].resolve()
    async function prepare(page: Page) {
      await page.addInitScript(wordsAtOnce)
      if (holdMain) await page.addInitScript(articlesFirst)
      if (stream) {
        await page.exposeFunction(
          'waitForArticlePage',
          (n: number) => gates[n - 1].promise,
        )
        await page.addInitScript(gateBody)
      }
      await page.route('**/api/public/translations/**', async (route) => {
        const request = route.request()
        if (request.method() !== 'POST') return route.fallback()
        if (!request.url().endsWith('/stream')) {
          const texts: string[] = request.postDataJSON().texts
          legacy.push(texts)
          if (!texts.includes(label)) return route.fallback()
          await link.promise
          return route.fulfill({
            json: { translated: true, texts: ['Next deck'] },
          })
        }
        const pages: Batch = request.postDataJSON().pages
        streams.push(pages)
        const order = [...pages].sort((a, b) => b.page - a.page)
        const events = order.map(({ page }) =>
          encodeEvent({
            event: 'page',
            page,
            status: 'translated',
            source: 'ja',
            texts: ['Chapter', String(page)],
          }),
        )
        return route.fulfill({
          contentType: 'text/event-stream',
          body: events.join('') + encodeEvent({ event: 'done' }),
        })
      })
    }
    await withReader(
      slug,
      async (page, model, { waitForIdle }) => {
        model.open()
        const translateLink = () => link.resolve()
        await use({
          page,
          streams,
          legacy,
          deliver,
          translateLink,
          waitForIdle,
        })
      },
      false,
      prepare,
      () => {
        link.resolve()
        for (const gate of gates) gate.resolve()
      },
    )
  }
}
