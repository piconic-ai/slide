import { z } from 'zod'
import { maxTitleItems } from '../share/list-title-translation'
import { LANGS, type Lang } from '../site/i18n'
import { withinCaps, type ReceiveCaps } from './receive-caps'
import { parseTranslationRequest } from './request'
import { normalizeSentence } from './sentences'
import type { PageTranslation } from './translate-page'

const maxConcurrentGroups = 4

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

  if (parsed.data.items.length > Math.min(maxTitleItems, caps.maxSentences))
    return { kind: 'too-large' }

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

type TitleItem = z.infer<typeof itemSchema>

type TitleGroup = { item: TitleItem; deck: string; indexes: number[] }[]

// Target and version are fixed. Keep distinct raw titles for the exact match.
export function titleGroups(
  items: readonly TitleItem[],
): Map<string, TitleGroup> {
  const copies = Map.groupBy(items.entries(), ([, { handle, slug, title }]) =>
    JSON.stringify([handle, slug, title]),
  )
  const entries = Array.from(copies.values(), (positions) => {
    const item = positions[0][1]
    return {
      item,
      deck: JSON.stringify([item.handle, item.slug]),
      indexes: positions.map(([index]) => index),
    }
  })
  return Map.groupBy(entries, ({ item }) => normalizeSentence(item.title))
}

export async function runTitleGroups(
  groups: ReturnType<typeof titleGroups>,
  run: (group: TitleGroup, title: string) => Promise<void>,
) {
  const pending = groups.entries()
  async function worker() {
    for (const [title, group] of pending) await run(group, title)
  }
  const length = Math.min(maxConcurrentGroups, groups.size)
  await Promise.all(Array.from({ length }, worker))
}

type TitleResult = { translated: true; texts: [string] } | { translated: false }

function titleResult(page: PageTranslation | null): TitleResult {
  if (page?.kind !== 'translated' || page.texts.length !== 1)
    return { translated: false }
  const [text] = page.texts
  if (!text?.trim()) return { translated: false }
  return { translated: true, texts: [text] }
}

export function titleResponse(pages: readonly (PageTranslation | null)[]) {
  return { results: pages.map(titleResult) }
}
