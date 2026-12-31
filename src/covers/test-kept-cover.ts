import type { DeckId } from '../decks/deck-id'
import type { Lang } from '../site/i18n'
import { keepShot } from './kept-shot-store'
import { FLAT_SHOT_BYTES, type ShotTarget } from './shot'
import { translatedImageShotKey } from './translated-image-shot'

type Stores = Pick<Env, 'DB' | 'UPLOADS'>

/** Keeps a picture in a language, as taking it does. No browser could draw it. */
async function keepPicture(
  env: Stores,
  deckId: string,
  target: ShotTarget,
  language: Lang,
) {
  const key = await translatedImageShotKey(target, language)
  const bytes = new Uint8Array(FLAT_SHOT_BYTES)
  const named = { target, key, deckId: deckId as DeckId }
  await keepShot(env, named, { kind: 'shot', bytes }, 1)
}

export const keepCover = (
  env: Stores,
  deckId: string,
  deploymentId: string,
  language: Lang,
) => keepPicture(env, deckId, { kind: 'cover', deploymentId }, language)

/** One page of the slides, as an article shows it. */
export const keepPage = (
  env: Stores,
  deckId: string,
  deploymentId: string,
  page: number,
  language: Lang,
) => keepPicture(env, deckId, { kind: 'page', deploymentId, page }, language)
