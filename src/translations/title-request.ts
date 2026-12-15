import { z } from 'zod'
import { LANGS, type Lang } from '../site/i18n'
import { withinCaps, type ReceiveCaps } from './receive-caps'
import { parseTranslationRequest } from './request'
import { normalizeSentence } from './sentences'
import type { PageTranslation } from './translate-page'

const itemSchema = z.strictObject({
  handle: z.string(),
  slug: z.string(),
  title: z.string(),
})

const schema = z.strictObject({
  target: z.enum(LANGS),
  items: z.array(itemSchema).min(1),
})

type TitleRequest =
  | ({ kind: 'ok' } & z.infer<typeof schema>)
  | { kind: 'malformed' }
  | { kind: 'too-large' }

export function parseTitleRequest(
  body: unknown,
  caps: ReceiveCaps,
): TitleRequest {
  const parsed = schema.safeParse(body)
  if (!parsed.success) return { kind: 'malformed' }

  const titles = parsed.data.items.map((item) => item.title)
  if (
    !withinCaps(titles, caps) ||
    !withinCaps(titles.map(normalizeSentence), caps)
  )
    return { kind: 'too-large' }
  return { kind: 'ok', ...parsed.data }
}

export function matchedTitleSentences(
  current: string | null,
  displayed: string,
  target: Lang,
  caps: ReceiveCaps,
): readonly string[] | null {
  if (current === null || current !== displayed) return null
  const request = parseTranslationRequest({ target, texts: [current] }, caps)
  return request.kind === 'ok' ? request.sentences : null
}

type TitleResult = { translated: true; texts: [string] } | { translated: false }

function titleResult(page: PageTranslation | null): TitleResult {
  if (page?.kind !== 'translated' || page.texts.length !== 1)
    return { translated: false }
  const [text] = page.texts
  if (!text?.trim()) return { translated: false }
  return { translated: true, texts: [text] }
}

export function titleResponse(
  items: readonly z.infer<typeof itemSchema>[],
  pages: readonly (PageTranslation | null)[],
) {
  const complete = pages.length === items.length
  return {
    results: items.map((_, index) =>
      titleResult(complete ? (pages[index] ?? null) : null),
    ),
  }
}
