import { resolve4, resolve6 } from 'node:dns/promises'
import { frameRefusal } from '../external-slides/frame-policy'
import {
  docswellPlayerUrl,
  speakerDeckSourceUrl,
  speakerDeckPlayer,
} from './external-player'
import { descriptionMetasOf, pageTextOf } from '../external-slides/page-text'
import { revealPresentation } from './external-reveal'
import {
  frameSource,
  headerEndpoints,
  htmlEndpoints,
  openGraphImage,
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
/** The heaviest cover in use in December 2026 was 1.7 MB. */
const MAX_IMAGE = 10 * 1024 * 1024
const IMAGE_TIMEOUT_MS = 10_000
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

/** The whole body, or null for one that is larger than it may be. */
async function readBytes(response: Response, limit: number) {
  if (Number(response.headers.get('Content-Length')) > limit) {
    await response.body?.cancel()
    return null
  }
  const reader = response.body?.getReader()
  if (!reader) return null
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const chunk = await reader.read()
    if (chunk.done) break
    size += chunk.value.length
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(chunk.value)
  }
  return new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer())
}

/** Only the fixed provider is contacted. The response contributes a player URL, never markup. */
export async function resolveSpeakerDeckPlayer(documentUrl: string) {
  const endpoint = new URL('https://speakerdeck.com/oembed.json')
  endpoint.searchParams.set('url', documentUrl)
  try {
    const response = await fetch(endpoint.href, {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) {
      await response.body?.cancel()
      return null
    }
    const body = await readText(response, MAX_OEMBED, false)
    const src = frameSource(JSON.parse(body), endpoint.href)
    return src && speakerDeckPlayer(documentUrl, src)
  } catch {
    return null
  }
}

class RefusedDestination extends Error {}

type PublicSource = { sourceUrl: string; sourceFormat?: 'reveal' }
type DiscoveryProgress = { source?: PublicSource; headerPlayer: string | null }
type Resource = { url: URL; response: Response }

async function advertisedPlayer(
  page: Resource,
  get: (url: string, accept: string) => Promise<Resource>,
  destination: (url: string) => Promise<URL>,
  progress: DiscoveryProgress,
) {
  const tried = new Set<string>()
  async function tryPlayer(
    endpoint: string | undefined,
    format: 'json' | 'xml',
  ) {
    if (!endpoint) return null
    const key = format + ':' + endpoint
    if (tried.has(key)) return null
    tried.add(key)
    try {
      const { url, response } = await get(
        endpoint,
        format === 'json'
          ? 'application/json, application/json+oembed'
          : 'text/xml, application/xml',
      )
      const body = await readText(response, MAX_OEMBED, false)
      const source =
        format === 'json'
          ? frameSource(JSON.parse(body), url.href)
          : xmlFrameSource(body, url.href)
      return source ? (await destination(source)).href : null
    } catch {
      return null
    }
  }
  const header = headerEndpoints(
    page.response.headers.get('Link') ?? '',
    page.url.href,
  )
  // Either the HTML body or the HTTP-advertised player can outlive the deadline.
  // Keep what each has confirmed while the other is still pending.
  const headerResult = tryPlayer(header.json, 'json').then((player) => {
    progress.headerPlayer = player
    return player
  })
  const html = await readText(page.response, MAX_HTML, true).catch(() => '')
  if (revealPresentation(html))
    progress.source = { sourceUrl: page.url.href, sourceFormat: 'reveal' }
  const headerPlayer = await headerResult
  if (headerPlayer) return headerPlayer
  const markup = htmlEndpoints(html, page.url.href)
  return (
    (await tryPlayer(markup.json, 'json')) ??
    (await tryPlayer(header.xml, 'xml')) ??
    (await tryPlayer(markup.xml, 'xml'))
  )
}

function publicResources(
  own: readonly string[],
  network: DiscoveryNetwork,
  signal: AbortSignal,
  allowHttp = false,
) {
  async function destination(raw: string) {
    signal.throwIfAborted()
    const url = publicEmbedUrl(raw, own, allowHttp)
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
  return { destination, get }
}

export async function discoverFrameRefusal(
  source: string,
  parent: string,
  own: readonly string[],
  network: DiscoveryNetwork = internet,
) {
  if (speakerDeckSourceUrl(source) || docswellPlayerUrl(source)) return null
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const resources = publicResources(own, network, signal, true)
  async function inspect() {
    const { url, response } = await resources.get(
      source,
      'text/html, application/xhtml+xml',
    )
    await response.body?.cancel()
    return frameRefusal(response.headers, url, new URL(parent))
  }
  try {
    return await Promise.race([
      inspect(),
      new Promise<null>((resolve) =>
        signal.addEventListener('abort', () => resolve(null), { once: true }),
      ),
    ])
  } catch {
    return null
  }
}

/**
 * What an external page offers readers: its cover and its title and
 * description, and every description its head declares in full, where an
 * author proves the page is theirs (F47-AC58).
 */
export type ExternalPage = {
  image: string | null
  title: string | null
  description: string | null
  descriptions: readonly string[]
}

/**
 * Reads an external page once for its cover, title and description. Null
 * when the page could not be read as HTML, so callers keep what they had.
 */
export async function discoverExternalPage(
  slideUrl: string,
  own: readonly string[],
  network: DiscoveryNetwork = internet,
): Promise<ExternalPage | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS)
  const { get, destination } = publicResources(
    own,
    network,
    signal,
    URL.parse(slideUrl)?.protocol === 'http:',
  )
  async function load(): Promise<ExternalPage | null> {
    const { url, response } = await get(
      slideUrl,
      'text/html, application/xhtml+xml',
    )
    const type = response.headers
      .get('Content-Type')
      ?.split(';')[0]
      .trim()
      .toLowerCase()
    if (type !== 'text/html' && type !== 'application/xhtml+xml') {
      await response.body?.cancel()
      return null
    }
    const html = await readText(response, MAX_HTML, true)
    const declared = openGraphImage(html, url.href)
    const image = declared
      ? await destination(declared).then(
          (checked) => checked.href,
          () => null,
        )
      : null
    return {
      image,
      ...pageTextOf(html),
      descriptions: descriptionMetasOf(html),
    }
  }
  try {
    return await Promise.race([
      load(),
      new Promise<null>((resolve) =>
        signal.addEventListener('abort', () => resolve(null), { once: true }),
      ),
    ])
  } catch {
    return null
  }
}

export async function discoverExternalCover(
  slideUrl: string,
  own: readonly string[],
  network: DiscoveryNetwork = internet,
): Promise<string | null> {
  const page = await discoverExternalPage(slideUrl, own, network)
  return page?.image ?? null
}

/**
 * The bytes of the image that an external page names as its cover, to be made
 * small (F44-AC52); null when it cannot be read. They are not given to a reader
 * as they are, and may be of anything: the address says so only by its name.
 */
export async function readExternalImage(
  imageUrl: string,
  own: readonly string[],
  network: DiscoveryNetwork = internet,
): Promise<Uint8Array<ArrayBuffer> | null> {
  const signal = AbortSignal.timeout(IMAGE_TIMEOUT_MS)
  const { get } = publicResources(own, network, signal)
  try {
    return await Promise.race([
      get(imageUrl, 'image/*').then(({ response }) =>
        readBytes(response, MAX_IMAGE),
      ),
      new Promise<null>((resolve) =>
        signal.addEventListener('abort', () => resolve(null), { once: true }),
      ),
    ])
  } catch {
    return null
  }
}

async function discover(
  slideUrl: string,
  own: readonly string[],
  network: DiscoveryNetwork,
  signal: AbortSignal,
  progress: DiscoveryProgress,
) {
  const { destination, get } = publicResources(own, network, signal)
  const page = await get(slideUrl, 'text/html, application/xhtml+xml')
  const type = page.response.headers
    .get('Content-Type')
    ?.split(';')[0]
    .trim()
    .toLowerCase()
  const html = type === 'text/html' || type === 'application/xhtml+xml'
  if (!html && type && /^[\w.+-]+\/[\w.+-]+$/.test(type)) {
    // Classify the source immediately, including when the producer stalls on cancellation.
    void page.response.body?.cancel().catch(() => {})
    throw new RefusedDestination()
  }
  progress.source = { sourceUrl: page.url.href }
  if (!html) {
    await page.response.body?.cancel()
    return null
  }
  return advertisedPlayer(page, get, destination, progress)
}

type PlayerDiscovery =
  | (PublicSource & { playerUrl: string | null })
  | { sourceUrl: null; playerUrl: null }

export async function discoverExternalPlayer(
  slideUrl: string,
  own: readonly string[],
  network: DiscoveryNetwork = internet,
): Promise<PlayerDiscovery> {
  const progress: DiscoveryProgress = { headerPlayer: null }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort()
      resolve(null)
    }, TIMEOUT_MS)
  })
  let playerUrl: string | null = null
  try {
    playerUrl = await Promise.race([
      discover(slideUrl, own, network, controller.signal, progress),
      timeout,
    ])
  } catch (error) {
    if (!progress.source && error instanceof RefusedDestination)
      return { sourceUrl: null, playerUrl: null }
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
  return {
    ...(progress.source ?? { sourceUrl: slideUrl }),
    playerUrl: playerUrl ?? progress.headerPlayer,
  }
}
