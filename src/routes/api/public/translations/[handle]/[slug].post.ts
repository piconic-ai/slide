import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { parseTranslationLimits } from '../../../../../translations/limits'
import { TRANSLATION_VERSION } from '../../../../../translations/prompt'
import { maxBodyBytes } from '../../../../../translations/receive-caps'
import { parseTranslationRequest } from '../../../../../translations/request'
import { translatePage } from '../../../../../translations/translate-page'
import {
  untranslatedSchema,
  ownOrigin,
  jsonOnly,
  readJsonWithin,
  JsonBody,
  publicDeck,
  translationPorts,
  storagePorts,
} from '../../../../../translations/shared-routes'

export default defineHandler({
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
    json.kind === 'ok' ? parseTranslationRequest(json.body, limits.caps) : json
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
})
