import { LANG_PARAM, type Lang } from '../site/i18n'

export function launchAddress(
  origin: string,
  lang: Lang,
  page: number | null = null,
) {
  const url = new URL('/_preview/launch', origin)
  url.searchParams.set(LANG_PARAM, lang)
  if (page !== null) url.searchParams.set('page', String(page))
  return url.href
}
