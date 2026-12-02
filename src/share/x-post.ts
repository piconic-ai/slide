export const X_POST_ORIGIN = 'https://platform.twitter.com'

/** Only an individual post can supply an ID to the fixed embed endpoint. */
export function xPostId(href: string): string | null {
  const url = URL.parse(href)
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    return null
  if (!/^(?:(?:www|mobile)\.)?(?:twitter|x)\.com$/iu.test(url.hostname))
    return null
  const post =
    /^\/(?:[a-z0-9_]{1,15}\/status|i\/web\/status)\/([1-9]\d{0,19})\/?$/iu.exec(
      url.pathname,
    )
  return post?.[1] ?? null
}

export function relatedFrameSources(allowed: string, hrefs: Iterable<string>) {
  for (const href of hrefs) {
    if (xPostId(href)) return [allowed, X_POST_ORIGIN].filter(Boolean).join(' ')
  }
  return allowed || "'none'"
}
