import { decodeHTMLAttribute } from 'entities'
import { elementAttributes } from '../uploads/description'

const DOCSWELL_ORIGIN = 'https://www.docswell.com'

/** Accept only the two verified player shapes, including their written paths. */
export function parsePlayerUrl(raw: string) {
  const input = raw.trim()
  const url = URL.parse(input)
  // The URL parser alone collapses dot segments and hides an empty query or fragment.
  const path = /^https:\/\/[^/\\@?#\s]+(\/[^?#]*)$/iu.exec(input)?.[1] ?? ''
  if (
    url?.origin === 'https://speakerdeck.com' &&
    /^\/player\/[a-f0-9]{32}$/u.test(path)
  )
    return { ok: true, service: 'speakerdeck', url: url.href } as const
  if (
    url?.origin === DOCSWELL_ORIGIN &&
    /^\/slide\/[A-Z0-9]{6}\/embed$/u.test(path)
  )
    return { ok: true, service: 'docswell', url: url.href } as const
  return { ok: false, reason: 'unsupported_player_url' } as const
}

export function docswellPlayerUrl(slideUrl: string): string | null {
  const url = URL.parse(slideUrl)
  if (
    !url ||
    url.username ||
    url.password ||
    (url.protocol !== 'http:' && url.protocol !== 'https:') ||
    (url.host !== 'www.docswell.com' && url.host !== 'docswell.com')
  )
    return null
  const id = /^\/s\/[^/]+\/([A-Z0-9]{6})-[^/]+$/u.exec(url.pathname)?.[1]
  return id ? `${DOCSWELL_ORIGIN}/slide/${id}/embed` : null
}

export function speakerDeckSourceUrl(slideUrl: string): string | null {
  const slide = URL.parse(slideUrl)
  return slide &&
    (slide.protocol === 'https:' || slide.protocol === 'http:') &&
    slide.host === 'speakerdeck.com' &&
    !slide.username &&
    !slide.password
    ? slide.href
    : null
}

export function speakerDeckPlayer(slideUrl: string, playerUrl: string) {
  if (!speakerDeckSourceUrl(slideUrl)) return null
  const player = parsePlayerUrl(playerUrl)
  return player.ok && player.service === 'speakerdeck' ? player.url : null
}

export function playerForTalk(slideUrl: string, stored: string | null) {
  return (
    docswellPlayerUrl(slideUrl) ??
    (stored && speakerDeckPlayer(slideUrl, stored))
  )
}

export function speakerDeckEmbed(slideUrl: string, code: string) {
  if (!code.trim()) return { ok: true, url: null } as const
  const attributes = elementAttributes(code, 'iframe').next().value
  const url = speakerDeckPlayer(
    slideUrl,
    decodeHTMLAttribute(attributes?.get('src') ?? ''),
  )
  return url
    ? ({ ok: true, url } as const)
    : ({ ok: false, reason: 'embedCode' } as const)
}
