import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import type { DeckId } from '../../../../decks/deck-id'
import {
  parseTranslationLimits,
  type TranslationLimitsOn,
} from '../../../../translations/limits'
import { pageKeyOf } from '../../../../translations/page-key'
import { TRANSLATION_VERSION } from '../../../../translations/prompt'
import { maxBodyBytes } from '../../../../translations/receive-caps'
import { findLinkedTranslation } from '../../../../translations/deck-link-store'
import {
  matchedTitleSentences,
  parseTitleRequest,
  runTitleGroups,
  titleGroups,
  titleResponse,
} from '../../../../translations/title-request'
import {
  translatePage,
  type PageTranslation,
} from '../../../../translations/translate-page'
import {
  untranslatedSchema,
  ownOrigin,
  jsonOnly,
  readJsonWithin,
  JsonBody,
  publicDeck,
  translationPorts,
  storagePorts,
} from '../../../../translations/shared-routes'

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

const titleResultSchema = z.union([
  untranslatedSchema,
  z.strictObject({ translated: z.literal(true), texts: z.tuple([z.string()]) }),
])

export default defineHandler({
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
})
