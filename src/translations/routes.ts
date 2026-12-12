import { Hono, type MiddlewareHandler } from 'hono'
import { deckSlugSchema } from '../decks/deck-id'
import { handleSchema } from '../share/handle'
import { readSharedDeployment } from '../share/store'
import { isOwnOrigin } from '../uploads/start-request'
import {
  parseTranslationLimits,
  reservationOf,
  type TranslationLimitsOn,
} from './limits'
import { TRANSLATION_VERSION } from './prompt'
import { parseTranslationRequest } from './request'
import { findPageTranslation, savePageTranslation } from './store'
import { translatePage, type TranslationPorts } from './translate-page'
import { reserveTranslation } from './usage-store'
import { askWorkersAi } from './workers-ai-client'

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
      ? askWorkersAi(env.AI)
      : () => Promise.reject(new Error('Workers AI unavailable')),
  }
}

translationRoutes.post('/:handle/:slug', ownOrigin, jsonOnly, async (c) => {
  const limits = parseTranslationLimits(c.env.TRANSLATION_LIMITS)
  if (limits.kind === 'off') return c.json({ translated: false })

  const body = await c.req.json().catch(() => null)
  const request = parseTranslationRequest(body, limits.caps)
  if (request.kind === 'malformed')
    return c.json({ error: 'Invalid translation request' }, 400)
  if (request.kind === 'too-large')
    return c.json({ error: 'Translation request exceeds limits' }, 413)

  const shared = await publicDeck(c.env.DB, c.req.param())
  if (!shared) return c.json({ translated: false })

  try {
    const ports = translationPorts(c.env, limits, shared.ownerUserId)
    const result = await translatePage(ports, {
      sentences: request.sentences,
      target: request.target,
      version: TRANSLATION_VERSION,
    })
    if (result.kind === 'translated')
      return c.json({ translated: true, texts: result.texts })
  } catch {
    console.error('Translation failed')
  }
  return c.json({ translated: false })
})
