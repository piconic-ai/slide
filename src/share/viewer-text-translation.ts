import type { Lang } from '../site/i18n'
import { type ReceiveCaps, withinCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'

export function viewerTextRequest(
  text: string | null,
  target: Lang,
  caps: ReceiveCaps | null,
): readonly [string] | null {
  if (text === null || !caps || !withinCaps([text], caps)) return null
  const normalized = [normalizeSentence(text)]
  return withinCaps(normalized, caps) && worthAsking(normalized, target)
    ? [text]
    : null
}

export const titleRequest = viewerTextRequest

type TextView = Readonly<{
  coverFace: Readonly<{ imageUrl: string | null }> | null
  translation: Readonly<{ caps: ReceiveCaps }> | null
}>

function holdsText(view: TextView, text: string | null, lang: Lang): boolean {
  return (
    !view.coverFace &&
    viewerTextRequest(text, lang, view.translation?.caps ?? null) !== null
  )
}

export function holdsTitle(
  view: TextView & { title: string | null },
  lang: Lang,
): boolean {
  return holdsText(view, view.title, lang)
}

export function descriptionHoldMark(
  view: TextView & { description: string | null },
  lang: Lang,
): '' | undefined {
  return holdsText(view, view.description, lang) ? '' : undefined
}

export function singleTranslation(answer: readonly string[] | null) {
  return answer?.length === 1 && answer[0]?.trim() ? answer[0] : null
}

export type ViewerTitle = Readonly<{ heading: string; tab: string }>

export function displayedTitle(
  original: ViewerTitle,
  answer: readonly string[] | null,
): ViewerTitle {
  // Only the final separator precedes the handle. The heading may contain it too.
  const suffix = original.tab.lastIndexOf(' - @')
  const heading = singleTranslation(answer)
  if (suffix < 0 || heading === null) return original
  return { heading, tab: heading + original.tab.slice(suffix) }
}
