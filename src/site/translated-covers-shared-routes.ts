import { listTranslationCaps } from '../translations/list-translation-caps'

/** Whether covers are taken in the languages of readers at all. */
export function takesTranslatedCovers(env: Env) {
  const flag: string = env.TRANSLATED_COVER_SHOTS
  return flag === 'on' && !!listTranslationCaps(env.TRANSLATION_LIMITS)
}
