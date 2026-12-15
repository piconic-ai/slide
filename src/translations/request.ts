import { z } from 'zod'
import { LANGS, type Lang } from '../site/i18n'
import { withinCaps, type ReceiveCaps } from './receive-caps'
import { normalizeSentences } from './sentences'

const schema = z.object({
  target: z.enum(LANGS),
  texts: z.array(z.string()),
})

export type TranslationRequest =
  | Readonly<{ kind: 'ok'; target: Lang; sentences: readonly string[] }>
  | Readonly<{ kind: 'malformed' }>
  | Readonly<{ kind: 'too-large' }>

/** The request body as the route may use it: checked once, here. */
export function parseTranslationRequest(
  body: unknown,
  caps: ReceiveCaps,
): TranslationRequest {
  const parsed = schema.safeParse(body)
  if (!parsed.success) return { kind: 'malformed' }

  const { target, texts } = parsed.data
  if (!withinCaps(texts, caps)) return { kind: 'too-large' }
  const sentences = normalizeSentences(texts)
  if (sentences === null) return { kind: 'malformed' }
  // Normalizing can lengthen text (some characters decompose), so the caps hold for what is sent on.
  if (!withinCaps(sentences, caps)) return { kind: 'too-large' }
  return { kind: 'ok', target, sentences }
}
