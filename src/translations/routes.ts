import { Hono, type MiddlewareHandler } from 'hono'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import { readTranslationAllowed } from './author-setting-store'
import {
  maxBodyBytes,
  parseTranslationLimits,
  reservationOf,
  type TranslationLimitsOn,
} from './limits'
import { TRANSLATION_VERSION } from './prompt'
import { parseTranslationRequest } from './request'
import { findPageTranslation, savePageTranslation } from './store'
import { translatePage, type TranslationPorts } from './translate-page'
import { reserveTranslation } from './usage-store'
import { askWorkersAi, parseGateway } from './workers-ai-client'

export const translationRoutes = new Hono<{ Bindings: Env }>()

const ownOrigin: MiddlewareHandler = async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  if (!isOwnOrigin(c.req.header('origin'), c.req.url))
    return c.json(
      { error: 'Request translations from the service’s own pages' },
      403,
    )
  await next()
}

const jsonOnly: MiddlewareHandler = async (c, next) => {
  if (
    c.req.header('content-type')?.split(';')[0]?.trim().toLowerCase() !==
    'application/json'
  )
    return c.json({ error: 'Send the request as application/json' }, 415)
  await next()
}

async function publicDeck(
  db: D1Database,
  params: { handle: string; slug: string },
) {
  const handle = handleSchema.safeParse(params.handle)
  const slug = deckSlugSchema.safeParse(params.slug)
  if (!handle.success || !slug.success) return null
  return readSharedDeployment(db, handle.data, slug.data)
}

function translationPorts(
  env: Env,
  limits: TranslationLimitsOn,
  ownerUserId: string,
): TranslationPorts {
  const now = Math.floor(Date.now() / 1000)
  return {
    find: (key) => findPageTranslation(env.DB, key),
    save: (key, translation) =>
      savePageTranslation(env.DB, { key, translation, now }),
    reserve: (sentences) =>
      reserveTranslation(
        env.DB,
        reservationOf(limits, { ownerUserId, sentences, now }),
      ),
    ask: env.AI
      ? askWorkersAi(env.AI, parseGateway(env.TRANSLATION_AI_GATEWAY))
      : () => Promise.reject(new Error('Workers AI unavailable')),
  }
}

type JsonBody = { kind: 'ok'; body: unknown } | { kind: 'too-large' }

async function readJsonWithin(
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

translationRoutes.post('/:handle/:slug', ownOrigin, jsonOnly, async (c) => {
  const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
  if (limits.kind === 'off') return c.json({ translated: false })

  const json = await readJsonWithin(c.req.raw, maxBodyBytes(limits.caps))
  const request =
    json.kind === 'ok' ? parseTranslationRequest(json.body, limits.caps) : json
  if (request.kind === 'malformed')
    return c.json({ error: 'Invalid translation request' }, 400)
  if (request.kind === 'too-large')
    return c.json({ error: 'Translation request exceeds limits' }, 413)

  try {
    const shared = await publicDeck(c.env.DB, c.req.param())
    if (!shared) return c.json({ translated: false })
    if (!(await readTranslationAllowed(c.env.DB, shared.ownerUserId)))
      return c.json({ translated: false })
    const ports = translationPorts(c.env, limits, shared.ownerUserId)
    const result = await translatePage(ports, {
      sentences: request.sentences,
      target: request.target,
      version: TRANSLATION_VERSION,
    })
    if (result.kind === 'translated')
      return c.json({ translated: true, texts: result.texts })
    if (result.reason === 'failed') console.error('Translation failed')
  } catch {
    console.error('Translation failed')
  }
  return c.json({ translated: false })
})
