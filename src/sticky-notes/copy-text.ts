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

type SlideLabel = Pick<CopySource, 'lang' | 'title'>

export function endCardCopyText(
  props: SlideLabel,
  memo: string,
  page: number | null,
  url: string,
) {
  return buildCopyText({
    lang: props.lang,
    title: props.title,
    memo,
    page,
    url,
  })
}

export function dialogCopyText(
  props: SlideLabel & { externalKey?: string },
  memo: string,
  page: number | null,
  path: string,
  origin: string,
) {
  const url = new URL(props.externalKey ?? path, origin).href
  return buildCopyText({
    lang: props.lang,
    title: props.title,
    memo,
    page,
    url,
  })
}

export function listCopyText(
  row: Pick<CopySource, 'lang' | 'title' | 'page' | 'url'>,
  memo: string,
  origin: string,
) {
  return buildCopyText({
    lang: row.lang,
    title: row.title,
    page: row.page,
    memo,
    url: new URL(row.url, origin).href,
  })
}
