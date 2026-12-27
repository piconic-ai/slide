import { LANG_NAMES, LANGS, langHref, messages, type Lang } from './i18n'

export const langChoiceText = messages({
  ja: { current: (name: string) => `表示言語: ${name}`, choices: '表示言語' },
  en: { current: (name: string) => `Language: ${name}`, choices: 'Language' },
})

/** The languages a page can be read in, each with the way to the page in it. */
export const langChoices = (current: Lang, url: URL) =>
  LANGS.map((lang) => ({
    lang,
    name: LANG_NAMES[lang],
    current: lang === current,
    href: langHref(url, lang),
  }))
