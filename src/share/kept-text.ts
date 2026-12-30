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

type Asked = Readonly<{ target: Lang; caps: ReceiveCaps }>

/** What a text is kept by; null for one that nobody would ask about. */
export async function keptTextHash(
  text: string | null,
  { target, caps }: Asked,
): Promise<string | null> {
  const request = viewerTextRequest(text, target, caps)
  return request && pageHashOf([normalizeSentence(request[0])])
}

/** Null where the reader's browser still has to ask, or has nothing to ask. */
export async function keptText(
  text: string | null,
  {
    kept,
    ...asked
  }: Asked & Readonly<{ kept: ReadonlyMap<string, StoredTranslation> }>,
): Promise<KeptText | null> {
  if (text === null || kept.size === 0) return null
  const answer = kept.get((await keptTextHash(text, asked)) ?? '')
  if (!answer) return null
  if (answer.kind === 'untranslatable') return { kind: 'original' }
  const translation = singleTranslation(answer.texts)
  if (translation === null) return null
  // A name may be the same in both languages: there is nothing to turn between.
  return normalizeSentence(translation) === normalizeSentence(text)
    ? { kind: 'original' }
    : { kind: 'translated', text: translation }
}

/** Whether any of what came with the page is read in translation. */
export const comesTranslated = (
  kept: Readonly<Record<string, KeptText | null>> | undefined,
) => Object.values(kept ?? {}).some((text) => text?.kind === 'translated')
