import { Parser } from 'htmlparser2'
import ipaddr from 'ipaddr.js'
import { parseHttpsUrl } from '../share/https-url'

export type OEmbedEndpoints = { json?: string; xml?: string }
const PRIVATE_SUFFIX =
  /\.(?:localhost|local|internal|intranet|lan|home|corp|arpa|onion)$/i
const DNS_NAME =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/i

/**
 * The external URL a page may be fetched from or framed at, or null. `own`
 * lists the service's own origins (src/site/service-origins.ts): none of
 * them, nor a subdomain of one, is ever taken for an external source.
 */
export function publicEmbedUrl(
  raw: string,
  own: readonly string[],
  allowHttp = false,
): URL | null {
  const http = allowHttp && URL.parse(raw)?.protocol === 'http:'
  if (http && URL.parse(raw)?.port) return null
  const parsed = parseHttpsUrl(
    http ? raw.replace(/^http:/i, 'https:') : raw,
    4096,
  )
  if (!parsed.ok) return null
  const url = new URL(parsed.url)
  const host = url.hostname.replace(/\.$/, '')
  if (url.port || !DNS_NAME.test(host) || PRIVATE_SUFFIX.test(host)) return null
  if (!own.length) return null
  for (const origin of own) {
    const ownHost = URL.parse(origin)?.hostname.replace(/\.$/, '')
    if (!ownHost || host === ownHost || host.endsWith('.' + ownHost))
      return null
  }
  if (http) url.protocol = 'http:'
  url.hostname = host
  return url
}

export function publicAddress(value: string) {
  if (!ipaddr.isValid(value)) return false
  const address = ipaddr.parse(value)
  // Internet-routed IPv6 unicast space is 2000::/3.
  return (
    address.range() === 'unicast' &&
    (address.kind() === 'ipv4' || (address.toByteArray()[0] & 0xe0) === 0x20)
  )
}

function formatOf(rel: string | undefined, type: string | undefined) {
  if (!rel?.toLowerCase().split(/\s+/).includes('alternate')) return null
  switch (type?.trim().toLowerCase()) {
    case 'application/json+oembed':
      return 'json'
    case 'text/xml+oembed':
    case 'application/xml+oembed':
      return 'xml'
    default:
      return null
  }
}

/** Link values may contain commas in the URI or inside quoted parameters. */
export function headerEndpoints(header: string, base: string): OEmbedEndpoints {
  const found: OEmbedEndpoints = {}
  for (const entry of header.matchAll(
    /<([^<>]+)>((?:[^",<]|"(?:[^"\\]|\\.)*")*)/g,
  )) {
    const params = new Map<string, string>()
    for (const match of entry[2].matchAll(
      /;\s*([\w-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s,]+))/g,
    ))
      params.set(match[1].toLowerCase(), match[2] ?? match[3])
    const format = formatOf(params.get('rel'), params.get('type'))
    if (format && !params.has('anchor'))
      found[format] ??= URL.parse(entry[1], base)?.href
  }
  return found
}

function eachTag(
  html: string,
  visit: (name: string, attributes: Record<string, string>) => void,
) {
  let inert = 0
  const opaque = new Set([
    'template',
    'noscript',
    'textarea',
    'iframe',
    'xmp',
    'svg',
    'math',
  ])
  new Parser({
    onopentag(name, attributes) {
      if (!inert) visit(name, attributes)
      if (opaque.has(name)) inert++
    },
    onclosetag(name) {
      if (opaque.has(name)) inert--
    },
  }).end(html)
}

/** Resolve the declared cover against the final document URL and its first base. */
export function openGraphImage(html: string, address: string): string | null {
  let head = true
  let base: string | undefined
  let image: string | undefined
  eachTag(html, (name, attrs) => {
    if (name === 'body') head = false
    if (!head) return
    if (name === 'base') base ??= attrs.href
    if (
      name === 'meta' &&
      (attrs.property ?? attrs.name)?.toLowerCase() === 'og:image'
    )
      image ??= attrs.content?.trim() || undefined
  })
  if (!image) return null
  const url = URL.parse(image, URL.parse(base ?? '', address)?.href ?? address)
  return url?.protocol === 'https:' ? url.href : null
}

export function htmlEndpoints(html: string, address: string): OEmbedEndpoints {
  let head = true
  let base: string | undefined
  const links: OEmbedEndpoints = {}
  eachTag(html, (name, attrs) => {
    if (name === 'body') head = false
    if (!head) return
    if (name === 'base' && base === undefined) base = attrs.href
    const format = name === 'link' && formatOf(attrs.rel, attrs.type)
    if (format && attrs.href) links[format] ??= attrs.href
  })
  const documentBase = URL.parse(base ?? '', address)?.href
  return {
    json: links.json && URL.parse(links.json, documentBase)?.href,
    xml: links.xml && URL.parse(links.xml, documentBase)?.href,
  }
}

/** Only character data in direct oembed fields; the parser never loads a DTD. */
export function xmlFrameSource(xml: string, endpoint: string): string | null {
  let valid = true
  let root = false
  const stack: string[] = []
  const record = { type: '', html: '' }
  new Parser(
    {
      onprocessinginstruction(name) {
        if (name !== '?xml') valid = false
      },
      onopentag(name) {
        if (!stack.length) {
          if (root || name !== 'oembed') valid = false
          root = true
        } else if (
          stack.length === 2 &&
          (stack[1] === 'type' || stack[1] === 'html')
        )
          valid = false
        stack.push(name)
      },
      onclosetag(_name, implied) {
        if (implied) valid = false
        stack.pop()
      },
      ontext(text) {
        if (stack.length !== 2) return
        const name = stack[1]
        if (name === 'type' || name === 'html') record[name] += text
      },
    },
    { xmlMode: true },
  ).end(xml)
  return valid && root
    ? frameSource({ ...record, type: record.type.trim() }, endpoint)
    : null
}

export function frameSource(data: unknown, endpoint: string): string | null {
  if (
    !data ||
    typeof data !== 'object' ||
    !('type' in data) ||
    (data.type !== 'rich' && data.type !== 'video') ||
    !('html' in data) ||
    typeof data.html !== 'string'
  )
    return null
  let src: string | undefined
  eachTag(data.html, (name, attrs) => {
    if (name === 'iframe' && !('srcdoc' in attrs)) src ??= attrs.src
  })
  return src ? (URL.parse(src, endpoint)?.href ?? null) : null
}

/** Successful lookups last a day, missing covers are retried after ten minutes. */
export const coverExpiresAt = (now: number, image: string | null) =>
  now + (image ? 86400 : 600) * 1000
