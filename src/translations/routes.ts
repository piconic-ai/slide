import { Hono, type MiddlewareHandler } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { deckSlugSchema, type DeckId } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import {
  parseTranslationLimits,
  reservationOf,
  type TranslationLimitsOn,
} from './limits'
import { pageKeyOf } from './page-key'
import { TRANSLATION_VERSION } from './prompt'
import { maxBodyBytes } from './receive-caps'
import { parseTranslationRequest } from './request'
import { findLinkedTranslation, saveLinkedTranslation } from './deck-link-store'
import {
  matchedTitleSentences,
  parseTitleRequest,
  runTitleGroups,
  titleGroups,
  titleResponse,
} from './title-request'
import {
  translatePage,
  type PageTranslation,
  type TranslationPorts,
} from './translate-page'
import type { BatchPorts } from './translate-batch'
import { reserveTranslation } from './usage-store'
import {
  askWorkersAi,
  askWorkersAiStream,
  parseGateway,
} from './workers-ai-client'

export const translationRoutes = new Hono<{ Bindings: Env }>()

export const ownOrigin: MiddlewareHandler = async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  if (!isOwnOrigin(c.req.header('origin'), c.req.url))
    return c.json(
      { error: 'Request translations from the service’s own pages' },
      403,
    )
  await next()
}

export const jsonOnly: MiddlewareHandler = async (c, next) => {
  if (
    c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return c.json({ error: 'Send the request as application/json' }, 415)
  await next()
}

export async function publicDeck(
  db: D1Database,
  params: { handle: string; slug: string },
) {
  const handle = handleSchema.safeParse(params.handle)
  const slug = deckSlugSchema.safeParse(params.slug)
  if (!handle.success || !slug.success) return null
  return readSharedDeployment(db, handle.data, slug.data)
}

function storagePorts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  deckId: DeckId,
): Pick<TranslationPorts, 'find' | 'reserve' | 'save'> {
  const now = Math.floor(Date.now() / 1000)
  return {
    find: (key) => findLinkedTranslation(env.DB, deckId, key),
    save: (key, translation) =>
      saveLinkedTranslation(env.DB, { deckId, key, translation, now }),
    reserve: (sentences) =>
      reserveTranslation(
        env.DB,
        reservationOf(limits, { ownerUserId, sentences, now }),
      ),
  }
}

export function batchPorts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  deckId: DeckId,
): BatchPorts {
  return {
    ...storagePorts(env, limits, ownerUserId, deckId),
    askStream: env.AI
      ? askWorkersAiStream(env.AI, parseGateway(env.TRANSLATION_AI_GATEWAY))
      : async function* () {
          throw new Error('Workers AI unavailable')
        },
  }
}

export function translationPorts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  deckId: DeckId,
): TranslationPorts {
  return {
    ...storagePorts(env, limits, ownerUserId, deckId),
    ask: env.AI
      ? askWorkersAi(env.AI, parseGateway(env.TRANSLATION_AI_GATEWAY))
      : () => Promise.reject(new Error('Workers AI unavailable')),
  }
}

export type JsonBody = { kind: 'ok'; body: unknown } | { kind: 'too-large' }

export async function readJsonWithin(
  request: Request,
  limit: number,
): Promise<JsonBody> {
  if (Number(request.headers.get('Content-Length')) > limit)
    return { kind: 'too-large' }

  const reader = request.body?.getReader()
  if (!reader) return { kind: 'ok', body: null }

  let bytes = 0
  const chunks: Uint8Array[] = []
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > limit) {
        await reader.cancel().catch(() => {})
        return { kind: 'too-large' }
      }
      if (chunk.value.byteLength) chunks.push(chunk.value)
    }
    const decoder = new TextDecoder('utf-8', { fatal: true })
    const parts = chunks.map((chunk) => decoder.decode(chunk, { stream: true }))
    parts.push(decoder.decode())
    return { kind: 'ok', body: JSON.parse(parts.join('')) }
  } catch {
    return { kind: 'ok', body: null }
  } finally {
    reader.releaseLock()
  }
}

type TitleBatch = Extract<ReturnType<typeof parseTitleRequest>, { kind: 'ok' }>

async function translateTitle(
  env: Env,
  limits: TranslationLimitsOn,
  target: TitleBatch['target'],
  lookup: ReturnType<typeof publicDeck>,
  title: string,
): Promise<PageTranslation | null> {
  try {
    const shared = await lookup
    if (!shared?.translationAllowed) return null
    const sentences = matchedTitleSentences(
      shared.title,
      title,
      target,
      limits.caps,
    )
    if (!sentences) return null
    const ports = translationPorts(
      env,
      limits,
      shared.ownerUserId,
      shared.deckId,
    )
    return await translatePage(ports, {
      sentences,
      target,
      version: TRANSLATION_VERSION,
    })
  } catch {
    console.error('Translation failed')
    return null
  }
}

async function savedTitle(
  env: Env,
  deckId: DeckId,
  target: TitleBatch['target'],
  title: string,
) {
  try {
    const key = await pageKeyOf({
      sentences: [title],
      target,
      version: TRANSLATION_VERSION,
    })
    const saved = await findLinkedTranslation(env.DB, deckId, key)
    return saved?.kind === 'translated' ? saved : null
  } catch {
    console.error('Translation failed')
    return null
  }
}

async function translateTitles(
  env: Env,
  limits: TranslationLimitsOn,
  { items, target }: TitleBatch,
) {
  const pages = new Array<PageTranslation | null>(items.length)
  await runTitleGroups(titleGroups(items), async (group, title) => {
    const decks = new Map<string, ReturnType<typeof publicDeck>>()
    const limited: { deckId: DeckId; indexes: number[] }[] = []
    for (const { item, deck, indexes } of group) {
      const lookup = decks.get(deck) ?? publicDeck(env.DB, item)
      decks.set(deck, lookup)
      const page = await translateTitle(env, limits, target, lookup, item.title)
      if (page?.kind === 'untranslated' && page.reason === 'limit') {
        const shared = await lookup
        if (shared) limited.push({ deckId: shared.deckId, indexes })
      }
      for (const index of indexes) pages[index] = page
    }
    for (const { deckId, indexes } of limited) {
      const saved = await savedTitle(env, deckId, target, title)
      for (const index of indexes) pages[index] = saved
    }
  })
  return titleResponse(pages)
}

const untranslatedSchema = z.strictObject({ translated: z.literal(false) })
const titleResultSchema = z.union([
  untranslatedSchema,
  z.strictObject({ translated: z.literal(true), texts: z.tuple([z.string()]) }),
])

translationRoutes.post(
  '/titles',
  defineHandler({
    response: z.union([
      untranslatedSchema,
      z.strictObject({ results: z.array(titleResultSchema) }),
    ]),
  })(ownOrigin, jsonOnly, async (c) => {
    const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
    if (limits.kind === 'off') return { translated: false }

    const json = await readJsonWithin(c.req.raw, maxBodyBytes(limits.caps))
    const request =
      json.kind === 'ok' ? parseTitleRequest(json.body, limits.caps) : json
    if (request.kind === 'malformed')
      throw new HTTPException(400, {
        res: c.json({ error: 'Invalid translation request' }, 400),
      })
    if (request.kind === 'too-large')
      throw new HTTPException(413, {
        res: c.json({ error: 'Translation request exceeds limits' }, 413),
      })

    return translateTitles(c.env, limits, request)
  }),
)

translationRoutes.post(
  '/:handle/:slug',
  defineHandler({
    param: z.object({ handle: z.string(), slug: z.string() }),
    response: z.union([
      untranslatedSchema,
      z.strictObject({
        translated: z.literal(true),
        texts: z.array(z.string()),
      }),
    ]),
  })(ownOrigin, jsonOnly, async (c, { param }) => {
    const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
    if (limits.kind === 'off') return { translated: false }

    const json = await readJsonWithin(c.req.raw, maxBodyBytes(limits.caps))
    const request =
      json.kind === 'ok'
        ? parseTranslationRequest(json.body, limits.caps)
        : json
    if (request.kind === 'malformed')
      throw new HTTPException(400, {
        res: c.json({ error: 'Invalid translation request' }, 400),
      })
    if (request.kind === 'too-large')
      throw new HTTPException(413, {
        res: c.json({ error: 'Translation request exceeds limits' }, 413),
      })

    try {
      const shared = await publicDeck(c.env.DB, param)
      if (!shared) return { translated: false }
      if (!shared.translationAllowed) return { translated: false }
      const ports = translationPorts(
        c.env,
        limits,
        shared.ownerUserId,
        shared.deckId,
      )
      const result = await translatePage(ports, {
        sentences: request.sentences,
        target: request.target,
        version: TRANSLATION_VERSION,
      })
      if (result.kind === 'translated')
        return { translated: true, texts: [...result.texts] }
      if (result.reason === 'failed') console.error('Translation failed')
    } catch {
      console.error('Translation failed')
    }
    return { translated: false }
  }),
)
