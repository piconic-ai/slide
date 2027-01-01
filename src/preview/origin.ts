import { z } from 'zod'
import { contentDomain, hostEnding } from './content-hosts'

const deploymentIdSchema = z.uuid()

/** In the place of a deployment's name, whose label it leaves room for. */
const STAR = /^\*-[a-z0-9-]{0,23}[a-z0-9]\.[^*]+$/

/**
 * Whether two hosts may belong to one site. Hosts in one site always share
 * their last two labels, so sharing them counts; this also counts some
 * distinct sites under suffixes such as co.jp, which is the safe side.
 */
function mayShareSite(a: string, b: string): boolean {
  const lastTwo = (host: string) => host.split('.').slice(-2).join('.')
  return lastTwo(a) === lastTwo(b) || a.endsWith(`.${b}`) || b.endsWith(`.${a}`)
}

/**
 * The configured content origin, such as `https://slideusercontent.example`, or one with
 * a star (src/preview/content-hosts.ts). Each deployment gets its own origin as a
 * subdomain of it. Null disables owner preview and content delivery.
 */
export function parseContentBase(
  value: string | undefined,
  publicOrigin: string,
): URL | null {
  if (!value) return null
  const url = new URL(value)
  const local = url.hostname === 'localhost'
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    throw new Error('CONTENT_ORIGIN must use https')
  if (
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    url.username ||
    url.password
  )
    throw new Error('CONTENT_ORIGIN must be a bare origin')
  if (url.hostname.endsWith('.'))
    throw new Error('CONTENT_ORIGIN must not end with a dot')
  if (url.hostname.includes('*') && !STAR.test(url.hostname))
    throw new Error('CONTENT_ORIGIN has a star in the wrong place')
  const management = new URL(publicOrigin).hostname
  // Local development shares localhost, where only d-* subdomains are content.
  if (
    !(local && url.hostname === management) &&
    mayShareSite(url.hostname, management)
  )
    throw new Error(
      'CONTENT_ORIGIN must be a different site from PUBLIC_ORIGIN',
    )
  return url
}

export type HostRoute =
  | Readonly<{ kind: 'management' }>
  | Readonly<{ kind: 'deployment'; deploymentId: string }>
  /** Under the content domain but not a deployment origin. */
  | Readonly<{ kind: 'content_other' }>

/**
 * Decides which app answers a request. Nothing on the content domain or its
 * subdomains reaches the management app, whatever its spelling.
 */
export function routeOfHost(
  base: URL | null,
  publicOrigin: string,
  url: URL,
): HostRoute {
  const host = url.hostname.replace(/\.+$/, '')
  if (!base || host === new URL(publicOrigin).hostname)
    return { kind: 'management' }
  const domain = contentDomain({ host: base.hostname })
  if (host !== domain && !host.endsWith(`.${domain}`))
    return { kind: 'management' }
  const deploymentId = deploymentOfUrl(base, url)
  return deploymentId
    ? { kind: 'deployment', deploymentId }
    : { kind: 'content_other' }
}

/** The origin that serves one deployment's files. */
export function deploymentOrigin(base: URL, deploymentId: string): string {
  const id = deploymentIdSchema.parse(deploymentId)
  return `${base.protocol}//d-${id}${hostEnding(base)}`
}

/**
 * The deployment a request URL addresses, or null when it is not a content
 * origin under `base`. Scheme and port must match the configuration.
 */
export function deploymentOfUrl(base: URL, url: URL): string | null {
  if (url.protocol !== base.protocol || url.port !== base.port) return null
  const suffix = hostEnding({ host: base.hostname })
  if (!url.hostname.endsWith(suffix)) return null
  const label = url.hostname.slice(0, -suffix.length)
  const match = /^d-(.+)$/.exec(label)
  const id = match?.[1]
  return id && deploymentIdSchema.safeParse(id).success ? id : null
}
