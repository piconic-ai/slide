import type { Lang } from '../site/i18n'
import { pageHashOf } from '../translations/page-key'
import type { ReceiveCaps } from '../translations/receive-caps'
import { normalizeSentence } from '../translations/sentences'
import type { StoredTranslation } from '../translations/store'
import { singleTranslation, viewerTextRequest } from './viewer-text-translation'

/** What the service has kept of a text: its translation, or that there is none to make. */
export type KeptText =
  | Readonly<{ kind: 'translated'; text: string }>
  | Readonly<{ kind: 'original' }>

/** Null where the reader's browser still has to ask, or has nothing to ask. */
export async function keptText(
  text: string | null,
  {
    target,
    caps,
    kept,
  }: Readonly<{
    target: Lang
    caps: ReceiveCaps
    kept: ReadonlyMap<string, StoredTranslation>
  }>,
): Promise<KeptText | null> {
  if (kept.size === 0) return null
  const request = viewerTextRequest(text, target, caps)
  if (!request) return null
  const own = normalizeSentence(request[0])
  const answer = kept.get(await pageHashOf([own]))
  if (!answer) return null
  if (answer.kind === 'untranslatable') return { kind: 'original' }
  const translation = singleTranslation(answer.texts)
  if (translation === null) return null
  // A name may be the same in both languages: there is nothing to turn between.
  return normalizeSentence(translation) === own
    ? { kind: 'original' }
    : { kind: 'translated', text: translation }
}

/** Whether any of what came with the page is read in translation. */
export const comesTranslated = (
  kept: Readonly<Record<string, KeptText | null>> | undefined,
) => Object.values(kept ?? {}).some((text) => text?.kind === 'translated')
