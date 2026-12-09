import type { Lang } from '../site/i18n'

export interface CopySource {
  lang: Lang
  memo: string
  title: string
  page: number | null
  url: string
}

export function buildCopyText({
  lang,
  memo,
  title,
  page,
  url,
}: CopySource): string {
  let label = title.trim().replace(/\s+/g, ' ')
  if (label && page !== null) {
    label += lang === 'ja' ? ` ${page} ページ` : `, page ${page}`
  }
  const sourceLine = label ? `— ${label} ${url}` : `— ${url}`
  return memo.trim() ? `${memo}\n${sourceLine}` : sourceLine
}
