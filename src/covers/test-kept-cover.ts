import type { DeckId } from '../decks/deck-id'
import type { Lang } from '../site/i18n'
import { keepShot } from './kept-shot-store'
import { FLAT_SHOT_BYTES } from './shot'
import { translatedImageShotKey } from './translated-image-shot'

/** Keeps a cover in a language, as taking it does. No browser could draw the picture. */
export async function keepCover(
  env: Pick<Env, 'DB' | 'UPLOADS'>,
  deckId: string,
  deploymentId: string,
  language: Lang,
) {
  const target = { kind: 'cover', deploymentId } as const
  const key = await translatedImageShotKey(target, language)
  const bytes = new Uint8Array(FLAT_SHOT_BYTES)
  const named = { target, key, deckId: deckId as DeckId }
  await keepShot(env, named, { kind: 'shot', bytes }, 1)
}
