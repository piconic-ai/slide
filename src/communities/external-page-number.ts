/** A request for a numbered external slide; the provider never exposes its current page. */
export type ExternalPageNumber = {
  kind: 'query' | 'hash' | 'reveal'
  page: number
}

export function externalPageNumber(
  value: string,
  format?: 'reveal',
): ExternalPageNumber | null {
  const url = new URL(value)
  const query = url.searchParams.get('slide')
  if (
    query === null &&
    (/^#\/(?:0|[1-9][0-9]{0,3})?$/.test(url.hash) ||
      (url.hash === '' && format === 'reveal'))
  ) {
    const page = Number(url.hash.slice(2)) + 1
    return page <= 9999 ? { kind: 'reveal', page } : null
  }
  const initial = query ?? (url.hash.slice(1) || '1')
  if (!/^[1-9][0-9]{0,3}$/.test(initial)) return null
  return { kind: query === null ? 'hash' : 'query', page: Number(initial) }
}

export function externalPageUrl(
  source: string,
  kind: ExternalPageNumber['kind'],
  page: number,
) {
  const url = new URL(source)
  if (kind === 'query') url.searchParams.set('slide', String(page))
  else url.hash = kind === 'hash' ? String(page) : '/' + (page - 1)
  return url.href
}
