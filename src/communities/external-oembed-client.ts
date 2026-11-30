import { resolve4, resolve6 } from 'node:dns/promises'
import {
  frameSource,
  headerEndpoints,
  htmlEndpoints,
  xmlFrameSource,
  publicAddress,
  publicEmbedUrl,
} from './external-oembed'

type DiscoveryNetwork = Readonly<{
  fetch: (request: Request) => Promise<Response>
  addresses: (hostname: string) => Promise<readonly string[]>
}>

// Workers resolves through public DNS and connects through its Internet egress.
// The route enables this transport on deployed Workers only.
async function addressRecords(
  lookup: (host: string) => Promise<string[]>,
  host: string,
) {
  try {
    return await lookup(host)
  } catch (error) {
    if (
      error instanceof Error &&
      'code' in error &&
      (error.code === 'ENODATA' || error.code === 'ENOTFOUND')
    )
      return []
    throw error
  }
}

const internet: DiscoveryNetwork = {
  fetch: (request) => fetch(request),
  addresses: async (host) =>
    (
      await Promise.all([
        addressRecords(resolve4, host),
        addressRecords(resolve6, host),
      ])
    ).flat(),
}

const MAX_HTML = 128 * 1024
const MAX_OEMBED = 64 * 1024
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 4000
const REDIRECT = new Set([301, 302, 303, 307, 308])

/** A page's head may precede a large inline deck. The oEmbed response must fit in its entirety. */
async function readText(response: Response, limit: number, prefix: boolean) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  const text = new TextDecoder()
  let result = ''
  let remaining = limit
  try {
    for (;;) {
      const chunk = await reader.read()
      if (chunk.done) return result + text.decode()
      if (chunk.value.length > remaining) {
        await reader.cancel()
        if (!prefix) throw new Error('oEmbed response too large')
        return result + text.decode(chunk.value.subarray(0, remaining))
      }
      result += text.decode(chunk.value, { stream: true })
      remaining -= chunk.value.length
    }
  } finally {
    reader.releaseLock()
  }
}

class RefusedDestination extends Error {}

async function discover(
  slideUrl: string,
  publicOrigin: string,
  contentOrigin: string,
  network: DiscoveryNetwork,
  signal: AbortSignal,
  onSource: (url: string) => void,
) {
  async function destination(raw: string) {
    signal.throwIfAborted()
    const url = publicEmbedUrl(raw, publicOrigin, contentOrigin)
    if (!url) throw new RefusedDestination()
    const addresses = await network.addresses(url.hostname)
    signal.throwIfAborted()
    if (!addresses.length) throw new Error('No DNS records')
    if (!addresses.every(publicAddress)) throw new RefusedDestination()
    return url
  }

  let redirects = 0
  async function get(raw: string, accept: string) {
    let next = raw
    for (;;) {
      const url = await destination(next)
      const requestUrl = url.href.split('#', 1)[0]
      const response = await network.fetch(
        new Request(requestUrl, {
          headers: { Accept: accept },
          redirect: 'manual',
          signal,
        }),
      )
      if (response.ok) return { url, response }
      await response.body?.cancel()
      const location = response.headers.get('Location')
      if (
        !REDIRECT.has(response.status) ||
        !location ||
        ++redirects > MAX_REDIRECTS
      )
        throw new Error('Failed to fetch oEmbed')
      // HTTP redirects inherit the source fragment only when Location omits it.
      next = new URL(location, url.href).href
      if (!location.includes('#')) next += url.href.slice(requestUrl.length)
    }
  }
  const page = await get(slideUrl, 'text/html, application/xhtml+xml')
  const type = page.response.headers
    .get('Content-Type')
    ?.split(';')[0]
    .trim()
    .toLowerCase()
  const html = type === 'text/html' || type === 'application/xhtml+xml'
  if (!html && type && /^[\w.+-]+\/[\w.+-]+$/.test(type))
    throw new RefusedDestination()
  onSource(page.url.href)
  if (!html) {
    await page.response.body?.cancel()
    return null
  }
  const header = headerEndpoints(
    page.response.headers.get('Link') ?? '',
    page.url.href,
  )
  let links = header
  if (header.json) await page.response.body?.cancel()
  else {
    const markup = htmlEndpoints(
      await readText(page.response, MAX_HTML, true),
      page.url.href,
    )
    links = { json: markup.json, xml: header.xml ?? markup.xml }
  }
  const endpoint = links.json ?? links.xml
  if (!endpoint) return null
  const { url, response } = await get(
    endpoint,
    links.json
      ? 'application/json, application/json+oembed'
      : 'text/xml, application/xml',
  )
  const body = await readText(response, MAX_OEMBED, false)
  const source = links.json
    ? frameSource(JSON.parse(body), url.href)
    : xmlFrameSource(body, url.href)
  return source ? (await destination(source)).href : null
}

type PlayerDiscovery =
  | { sourceUrl: string; playerUrl: string | null }
  | { sourceUrl: null; playerUrl: null }

export async function discoverExternalPlayer(
  slideUrl: string,
  publicOrigin: string,
  contentOrigin: string,
  network: DiscoveryNetwork = internet,
): Promise<PlayerDiscovery> {
  let confirmedSource: string | undefined
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(null)
    }, TIMEOUT_MS)
  })
  try {
    const playerUrl = await Promise.race([
      discover(
        slideUrl,
        publicOrigin,
        contentOrigin,
        network,
        controller.signal,
        (confirmed) => {
          confirmedSource = confirmed
        },
      ),
      timeout,
    ])
    return { sourceUrl: confirmedSource ?? slideUrl, playerUrl }
  } catch (error) {
    if (!confirmedSource && error instanceof RefusedDestination)
      return { sourceUrl: null, playerUrl: null }
    return { sourceUrl: confirmedSource ?? slideUrl, playerUrl: null }
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
}
