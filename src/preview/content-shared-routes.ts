import type { Context } from 'hono'
import { createFactory } from 'hono/factory'
import { z } from 'zod'
import { randomToken } from '../auth/owner-session'
import { VERSION_WORKER_PATH } from '../offline/limits'
import { injectedValidator, injectIntoBytes } from '../pages/inject'
import { pageScript, scriptHashSource } from '../pages/script'
import { matchesIfNoneMatch, weakEtag } from './etag'
import {
  type FrameFailure,
  unavailableFrame,
  unavailableFramePolicy,
} from './pages'
import { storedFileUrl, type StoredFileRef } from './stored-file'
import { serveStoredFile } from './stored-file-store'

/** The cached entrypoint holding stored bytes, from ctx.exports. */
export type CachedFiles = Readonly<{
  fetch(request: Request): Promise<Response>
}>

export type ContentEnv = {
  Bindings: Env
  Variables: { deploymentId: string; cachedFiles: CachedFiles | null }
}

export const { defineHandler } = createFactory<ContentEnv>()

export const now = () => Math.floor(Date.now() / 1000)
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/)

/**
 * Author files run as their own origin at the top level or in a frame. They
 * get no forms, popups, or service workers of their own. Who may frame them
 * is told by `frameAncestor`; see frameAncestorOf. `workerSrc` names the one
 * worker they may register (see workerSrcOf): the service's, which keeps a
 * public version for offline reading and drops it when the service
 * withdraws it.
 */
const contentPolicy = (frameAncestor: string, workerSrc: string) =>
  `sandbox allow-scripts allow-same-origin; worker-src ${workerSrc}; frame-ancestors ${frameAncestor}`

/**
 * Author files reach the browser byte for byte. no-transform keeps the edge
 * from rewriting HTML (for example Replace insecure JavaScript libraries),
 * which would also make it drop the ETag that revalidation relies on.
 */
const OWNER_FILE_CACHE = 'private, no-store, no-transform'
const PUBLIC_FILE_CACHE = 'no-cache, no-transform'

/** A built file of the service, read from the assets by the management origin's address. */
export async function builtFile(c: ContentContext, path: string) {
  const asset = await c.env.ASSETS.fetch(
    new Request(new URL(path, c.env.PUBLIC_ORIGIN)),
  ).catch(() => null)
  return asset?.ok ? asset.text() : null
}

/**
 * Why the viewer's own frame got no slides, or null for any other request.
 * The viewer's frame is the one move the session counts for that comes from
 * the slides' own page (see launchedFrame), so it is `same-origin`; a frame
 * of another site asking for the same slides gets the plain answer.
 */
export function frameFailureOf(
  c: ContentContext,
  access: 'reopen' | 'not_found',
): FrameFailure | null {
  const own =
    c.req.header('Sec-Fetch-Dest') === 'iframe' &&
    c.req.header('Sec-Fetch-Site') === 'same-origin'
  if (!own) return null
  return access === 'reopen' ? 'expired' : 'unsupported'
}

/** The answer to a viewer's frame that cannot show its owner-only version. */
export function frameUnavailable(
  c: ContentContext,
  reason: FrameFailure,
  status: 401 | 404,
) {
  const nonce = randomToken()
  const origin = new URL(c.env.PUBLIC_ORIGIN).origin
  c.header('Content-Security-Policy', unavailableFramePolicy(origin, nonce))
  return c.html(unavailableFrame(origin, nonce, reason), status)
}

type ContentContext = Context<ContentEnv>

/** The origin the page script tells, from the service's settings alone. */
export const viewerOrigin = (c: ContentContext) =>
  new URL(c.env.PUBLIC_ORIGIN).origin

/**
 * The page script that goes inline into a version's top page, and its hash,
 * which names it in the validator.
 */
type PageInjection = Readonly<{ script: string; hash: string }>

/**
 * Whether the file is the version's top page, the one the viewer frames
 * and whose fragment is the page on screen. Other HTML pages are served as
 * stored: a page they told would be taken for a page of the top one.
 */
export const isTopPage = (path: string, mediaType: string) =>
  path === 'index.html' && /^text\/html\s*(;|$)/i.test(mediaType)

export async function pageInjection(c: ContentContext): Promise<PageInjection> {
  const script = pageScript(viewerOrigin(c))
  return { script, hash: await scriptHashSource(script) }
}

/** The bytes to serve: the top page with the page script, else as stored. */
async function servedBody(
  body: ReadableStream,
  injection: PageInjection | null,
): Promise<ReadableStream | Uint8Array<ArrayBuffer>> {
  if (!injection) return body
  const stored = new Uint8Array(await new Response(body).arrayBuffer())
  return injectIntoBytes(stored, injection.script) ?? stored
}

type DeployedFile = Readonly<{
  objectKey: string
  mediaType: string
  sha256: string
}>

/**
 * Who may frame a served file. Owner-only files stay inside the management
 * origin. Public files may be framed anywhere: the page other sites embed
 * frames them, and a browser checks every ancestor of a frame, the site
 * around that page included. The policy's sandbox holds whoever frames
 * them.
 */
const frameAncestorOf = (access: 'owner' | 'public', publicOrigin: string) =>
  access === 'owner' ? new URL(publicOrigin).origin : '*'

/**
 * The only worker a file may register. Public files may register the
 * service's own (and no other path of the author's), the one that serves a
 * version stored for offline reading. A path-qualified source matches that
 * one file, which every browser checked in docs/dev/f37-offline-reading.md
 * enforces. The author's own preview registers none.
 */
const workerSrcOf = (access: 'owner' | 'public', versionOrigin: string) =>
  access === 'owner' ? "'none'" : `${versionOrigin}${VERSION_WORKER_PATH}`

/** Headers of a served author file, for whoever may read it. */
export const fileHeaders = (
  mediaType: string,
  frameAncestor: string,
  workerSrc: string,
) => ({
  'Content-Type': mediaType,
  'Content-Security-Policy': contentPolicy(frameAncestor, workerSrc),
})

/** The policy among a file's headers, for an answer without the file. */
const policiesOf = (headers: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(headers).filter(([name]) =>
      name.startsWith('Content-Security-Policy'),
    ),
  )

/** Owner-only bytes, read straight from R2: they never enter a shared cache. */
export async function serveOwnerFile(
  c: ContentContext,
  file: DeployedFile,
  headers: Record<string, string>,
  injection: PageInjection | null,
) {
  const object = await c.env.UPLOADS.get(file.objectKey)
  if (!object) return c.text('Not found', 404)
  return c.body(await servedBody(object.body, injection), 200, {
    ...headers,
    'Cache-Control': OWNER_FILE_CACHE,
    // For browsers that send no Fetch Metadata: no other origin may embed
    // an owner-only file.
    'Cross-Origin-Resource-Policy': 'same-origin',
  })
}

/**
 * Public bytes, through the internal cache. Browsers revalidate every time,
 * so a stop takes effect at once. The internal cache keeps the stored
 * bytes; the page script goes into the top page after it, and the
 * validator names the script too.
 */
export async function servePublicFile(
  c: ContentContext,
  file: StoredFileRef,
  headers: Record<string, string>,
  cachedFiles: CachedFiles | null,
  injection: PageInjection | null,
) {
  const validator = injection
    ? injectedValidator(file.sha256, injection.hash)
    : file.sha256
  c.header('Cache-Control', PUBLIC_FILE_CACHE)
  c.header('ETag', weakEtag(validator))
  if (matchesIfNoneMatch(c.req.header('If-None-Match'), validator))
    // A browser applies this to the copy it kept, which may be older than
    // the policy.
    return c.body(null, 304, policiesOf(headers))
  const internal = new Request(storedFileUrl(file))
  const stored = cachedFiles
    ? await cachedFiles.fetch(internal)
    : await serveStoredFile(c.env.UPLOADS, internal)
  if (!stored.ok) return c.text('Not found', 404)
  // Shows whether the bytes came from the internal cache, for operators.
  c.header('X-Content-Cache', stored.headers.get('Cf-Cache-Status') ?? 'none')
  // HEAD drops the body; release the internal one rather than leave it.
  if (c.req.method === 'HEAD') {
    await stored.body?.cancel()
    return c.body(null, 200, headers)
  }
  if (!stored.body) return c.body('', 200, headers)
  return c.body(await servedBody(stored.body, injection), 200, headers)
}

export { frameAncestorOf, workerSrcOf }
