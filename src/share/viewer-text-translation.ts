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

type TextView = Readonly<{
  coverFace: Readonly<{ imageUrl: string | null }> | null
  translation: Readonly<{ caps: ReceiveCaps }> | null
}>

function asksFor(view: TextView, text: string | null, lang: Lang): boolean {
  return (
    !view.coverFace &&
    viewerTextRequest(text, lang, view.translation?.caps ?? null) !== null
  )
}

/** Whether a translation of the title is worth asking for, where none is kept. */
export function asksForTitle(
  view: TextView & { title: string | null },
  lang: Lang,
): boolean {
  return asksFor(view, view.title, lang)
}

/** The same for the description. */
export function asksForDescription(
  view: TextView & { description: string | null },
  lang: Lang,
): boolean {
  return asksFor(view, view.description, lang)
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
