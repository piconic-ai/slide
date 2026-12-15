import type { Lang } from '../site/i18n'
import { type ReceiveCaps, withinCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import { worthAsking } from '../translations/source-language'

export function titleRequest(
  title: string | null,
  target: Lang,
  caps: ReceiveCaps | null,
): readonly [string] | null {
  if (title === null || !caps || !withinCaps([title], caps)) return null
  const normalized = [normalizeSentence(title)]
  return withinCaps(normalized, caps) && worthAsking(normalized, target)
    ? [title]
    : null
}

export type ViewerTitle = Readonly<{ heading: string; tab: string }>

export function displayedTitle(
  original: ViewerTitle,
  answer: readonly string[] | null,
): ViewerTitle {
  // Only the final separator precedes the handle. The heading may contain it too.
  const suffix = original.tab.lastIndexOf(' - @')
  if (suffix < 0 || answer?.length !== 1 || !answer[0]?.trim()) return original
  return { heading: answer[0], tab: answer[0] + original.tab.slice(suffix) }
}
