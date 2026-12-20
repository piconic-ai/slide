import { routeOf } from '@/zero/shared'
import { vi } from 'vitest'
import type { CachedEntrypoints } from '../app/cached-entrypoints'
import type { FakeBrowserBinding } from '../test-browser-setup'
import type { ChatMessage } from '../translations/prompt'
import { modelLines, readModelInput } from '../translations/test-model'
import { translatedImageShotKey } from './translated-image-shot'

type Ports = {
  now: () => number
  miss: (request: Request) => Promise<Response>
  send: (request: Request, context: ExecutionContext) => Promise<Response>
}

// Model path-based storage and expiry, without assuming concurrent misses coalesce.
export function cacheOf({ now, miss }: Pick<Ports, 'now' | 'miss'>) {
  const stored = new Map<string, { response: Response; until: number }>()
  const fetch = vi.fn(async (request: Request) => {
    const path = new URL(request.url).pathname
    const hit = stored.get(path)
    if (hit && hit.until > now()) return hit.response.clone()
    stored.delete(path)
    const response = await miss(request)
    const control = response.headers.get('Cache-Control') ?? ''
    const age = /^public, max-age=(\d+)/.exec(control)
    if (age)
      stored.set(path, {
        response: response.clone(),
        until: now() + Number(age[1]) * 1000,
      })
    return response
  })
  const context: ExecutionContext = {
    props: {},
    exports: {},
    waitUntil() {},
    passThroughOnException() {},
    mapVirtualHost: () => '',
    abort() {},
    get tracing(): Tracing {
      throw new Error('Tracing is unavailable in this test')
    },
  }
  const entries: CachedEntrypoints = { TranslatedCoverShots: { fetch } }
  Object.assign(context.exports, entries)
  return { context, stored, fetch }
}

export const jpeg = 'English'.padEnd(8000)

export async function setup(
  id: string,
  origin: string,
  ports: Ports,
  text = '本文',
) {
  const browser: FakeBrowserBinding = {
    shoot: () => new Response(jpeg),
    evaluate: async (question) => {
      const { message } = question as { message: { type: string; id: string } }
      const reply = (data: unknown) => ({
        origin: `https://d-${id}.content.example`,
        fromFrame: true,
        data,
      })
      if (message.type === 'slide:text-request') {
        return reply({
          type: 'slide:text',
          page: 1,
          id: message.id,
          texts: text ? [text] : [],
        })
      }
      if (message.type === 'slide:translation')
        return reply({ type: 'slide:translated', id: message.id })
      return reply({ type: 'slide:page', page: 1, total: 5 })
    },
  }
  const run = vi.fn(
    async (_model: string, input: { messages: ChatMessage[] }) => {
      const { pages } = readModelInput(input.messages)
      const content = modelLines(pages, 'ja', () => 'Body')
      return { choices: [{ message: { content } }] }
    },
  )
  const limits = {
    uncheckedSentencesAccepted: true,
    monthlyBudgetUnits: 1000,
    authorMonthlyBudgetUnits: 1000,
    unitsPerMillionChars: 1_000_000,
    authorWindowSeconds: 3600,
    authorPagesPerWindow: 100,
    maxSentences: 5,
    maxSentenceChars: 101,
    maxTotalChars: 101,
  }
  const limit = vi.fn(async () => ({ success: true }))
  const target = { kind: 'cover', deploymentId: id } as const
  const key = await translatedImageShotKey(target, 'en')
  const cache = cacheOf(ports)
  const get = (path = 'en/' + id + '.jpg', init?: RequestInit) =>
    ports.send(
      new Request(
        origin + routeOf('GET /covers/:file', { params: { file: '' } }) + path,
        init,
      ),
      cache.context,
    )
  return { ...cache, get, id, key, target, browser, run, limit, limits }
}
