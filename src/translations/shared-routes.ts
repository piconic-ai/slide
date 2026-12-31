import type { MiddlewareHandler } from 'hono'
import { z } from 'zod'
import { deckSlugSchema, type DeckId } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import { reservationOf, type TranslationLimitsOn } from './limits'
import { findLinkedTranslation, saveLinkedTranslation } from './deck-link-store'
import type { PageKey } from './page-key'
import type { StoredTranslation } from './store'
import type { TranslationPorts } from './translate-page'
import type { BatchPorts } from './translate-batch'
import { reserveTranslation } from './usage-store'
import {
  askWorkersAi,
  askWorkersAiStream,
  parseGateway,
} from './workers-ai-client'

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

export function storagePorts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  deckId: DeckId,
  /** The version on the reader's screen, where that is the public one. */
  seenIn?: string,
): Readonly<{
  find: (
    key: PageKey,
    pages?: readonly number[],
  ) => Promise<StoredTranslation | null>
  save: (
    key: PageKey,
    translation: StoredTranslation,
    pages?: readonly number[],
  ) => Promise<void>
  reserve: TranslationPorts['reserve']
}> {
  const now = Math.floor(Date.now() / 1000)
  const seenAs = (pages: readonly number[] | undefined) =>
    seenIn === undefined || pages === undefined
      ? undefined
      : { deploymentId: seenIn, pages }
  return {
    find: (key, pages) =>
      findLinkedTranslation(env.DB, deckId, key, seenAs(pages)),
    save: (key, translation, pages) =>
      saveLinkedTranslation(env.DB, {
        deckId,
        key,
        translation,
        now,
        seen: seenAs(pages),
      }),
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
  seenIn?: string,
): BatchPorts {
  return {
    ...storagePorts(env, limits, ownerUserId, deckId, seenIn),
    askStream: env.AI
      ? askWorkersAiStream(env.AI, parseGateway(env.TRANSLATION_AI_GATEWAY))
      : // oxlint-disable-next-line require-yield -- it fails where its answer is read, as the model does
        async function* () {
          throw new Error('Workers AI unavailable')
        },
  }
}

export function translationPorts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
  deckId: DeckId,
  seenIn?: string,
): TranslationPorts & ReturnType<typeof storagePorts> {
  return {
    ...storagePorts(env, limits, ownerUserId, deckId, seenIn),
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

export const untranslatedSchema = z.strictObject({
  translated: z.literal(false),
})
