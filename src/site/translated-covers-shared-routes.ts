import { listTranslationCaps } from '../translations/list-translation-caps'

/** Whether a page that lists slides has their covers in the language of its reader. */
export function takesTranslatedCovers(env: Env, listsSlides = true) {
  const flag: string = env.TRANSLATED_COVER_SHOTS
  return (
    listsSlides &&
    flag === 'on' &&
    !!listTranslationCaps(env.TRANSLATION_LIMITS)
  )
}
