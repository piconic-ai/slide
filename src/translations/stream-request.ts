import { z } from 'zod'
import { LANGS, type Lang } from '../site/i18n'
import { withinCaps, type ReceiveCaps } from './receive-caps'
import { normalizeSentences } from './sentences'
import { STREAM_MAX_PAGES, streamCapsFor, type StreamPage } from './stream-caps'

const pageSchema = z.object({
  page: z.int().positive(),
  texts: z.array(z.string()),
})

const schema = z.object({
  target: z.enum(LANGS),
  version: z.uuid().optional(),
  pages: z
    .array(pageSchema)
    .min(1)
    .refine(
      (pages) => new Set(pages.map(({ page }) => page)).size === pages.length,
    ),
})

export type StreamRequest =
  | Readonly<{
      kind: 'ok'
      target: Lang
      /** Of the slides on the screen; a page from before this was told says none. */
      version: string | undefined
      pages: readonly StreamPage[]
    }>
  | Readonly<{ kind: 'malformed' }>
  | Readonly<{ kind: 'too-large' }>

export function parseStreamRequest(
  body: unknown,
  caps: ReceiveCaps,
): StreamRequest {
  const parsed = schema.safeParse(body)
  if (!parsed.success) return { kind: 'malformed' }

  const { target, pages } = parsed.data
  if (pages.length > STREAM_MAX_PAGES) return { kind: 'too-large' }

  const limits = streamCapsFor(caps, pages.length)
  if (
    !withinCaps(
      pages.flatMap(({ texts }) => texts),
      limits,
    )
  )
    return { kind: 'too-large' }

  const normalized: StreamPage[] = []
  for (const { page, texts } of pages) {
    const sentences = normalizeSentences(texts)
    if (sentences === null) return { kind: 'malformed' }
    normalized.push({ page, sentences })
  }

  // NFC can decompose a character into several code points.
  if (
    !withinCaps(
      normalized.flatMap(({ sentences }) => sentences),
      limits,
    )
  )
    return { kind: 'too-large' }
  return {
    kind: 'ok',
    target,
    version: parsed.data.version,
    pages: normalized,
  }
}
