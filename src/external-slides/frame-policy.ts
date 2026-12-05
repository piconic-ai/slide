export type FrameRefusal = 'x-frame-options' | 'frame-ancestors'

const matchesScheme = (source: string, actual: string) =>
  source === actual || (source === 'http:' && actual === 'https:')

function matchesAncestor(token: string, document: URL, parent: URL) {
  if (token === '*') return true
  if (token.toLowerCase() === "'self'") return document.origin === parent.origin
  if (/^[a-z][a-z0-9+.-]*:$/i.test(token))
    return matchesScheme(token.toLowerCase(), parent.protocol)
  const hostSource =
    /^(?:(https?):\/\/)?(\*|(?:\*\.)?[a-z0-9.-]+)(?::(\*|\d+))?(\/[^?#]*)?$/i.exec(
      token,
    )
  if (!hostSource) return false
  const [, scheme, host, port, path] = hostSource
  if (
    !matchesScheme(
      scheme ? scheme.toLowerCase() + ':' : document.protocol,
      parent.protocol,
    )
  )
    return false
  if (
    port !== '*' &&
    (port ?? '') !== parent.port &&
    !(
      parent.port === '' &&
      port === (parent.protocol === 'https:' ? '443' : '80')
    )
  )
    return false
  if (path && path !== '/') return false
  const name = host!.toLowerCase()
  return (
    name === '*' ||
    (name.startsWith('*.')
      ? parent.hostname.endsWith(name.slice(1))
      : parent.hostname === name)
  )
}

/** Enforced policies intersect. Report-only policies never block the frame. */
export function frameRefusal(
  headers: Headers,
  document: URL,
  parent: URL,
): FrameRefusal | null {
  let hasAncestors = false
  for (const policy of (headers.get('Content-Security-Policy') ?? '').split(
    ',',
  )) {
    const directive = policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .find((parts) => parts[0]?.toLowerCase() === 'frame-ancestors')
    if (!directive) continue
    hasAncestors = true
    if (
      !directive
        .slice(1)
        .some((token) => matchesAncestor(token, document, parent))
    )
      return 'frame-ancestors'
  }
  if (hasAncestors) return null
  const options = new Set(
    (headers.get('X-Frame-Options') ?? '')
      .split(',')
      .map((value) => value.trim().toLowerCase()),
  )
  if (
    options.has('deny') ||
    (options.has('sameorigin') &&
      (options.size > 1 || parent.origin !== document.origin))
  )
    return 'x-frame-options'
  return null
}

export function frameAdvice(
  reason: FrameRefusal,
  origin: string,
  lang: 'ja' | 'en',
) {
  const directive = 'frame-ancestors ' + origin
  if (reason === 'x-frame-options')
    return lang === 'ja'
      ? `この資料は埋め込めません。配布元で X-Frame-Options を外し、Content-Security-Policy の ${directive} で許可してください。`
      : `This document cannot be embedded. On the source site, remove X-Frame-Options and allow the viewer with Content-Security-Policy: ${directive}.`
  return lang === 'ja'
    ? `この資料は埋め込めません。配布元の Content-Security-Policy の frame-ancestors に ${origin} を追加してください。`
    : `This document cannot be embedded. Add ${origin} to frame-ancestors in the source site's Content-Security-Policy.`
}
