import type { Frame, Request as PlaywrightRequest } from 'playwright'

const siteOf = (url: URL) => url.hostname.split('.').slice(-2).join('.')

/** Frames that have been answered a navigation. */
const moved = new WeakSet<Frame>()

/** The page whose request this is: who the Fetch Metadata speaks of. */
function initiatorOf(request: PlaywrightRequest, wasMoved: boolean) {
  const frame = request.frame()
  if (!request.isNavigationRequest()) return frame.url()
  // A navigation is made by the reader (a top frame), by a frame that
  // already holds a document of ours and moves itself (a page that refreshes
  // or redirects), or by the page around a frame not yet loaded.
  // A form the page posts is made by that page; an address is the reader's.
  if (!frame.parentFrame())
    return request.method() === 'POST' ? frame.url() : undefined
  return wasMoved ? frame.url() : frame.parentFrame()?.url()
}

const siteRelation = (from: URL | null, target: URL) => {
  if (!from) return 'none'
  if (from.origin === target.origin) return 'same-origin'
  return siteOf(from) === siteOf(target) ? 'same-site' : 'cross-site'
}

/**
 * The headers the Worker would receive. Firefox reports the Fetch Metadata
 * it sends. Chromium adds them after interception, so they are given the
 * values the network carries; the cookie is Chromium's own decision. The
 * values cover what these tests request (a page the reader opens, a frame,
 * a script), not every kind of request; Firefox is the engine that shows
 * what a browser really sends.
 */
export async function forwardedHeaders(request: PlaywrightRequest) {
  const headers = await request.allHeaders()
  // The built component is same-origin in the browser; the local asset binding uses a different host.
  if (
    request.method() === 'GET' &&
    new URL(request.url()).pathname.startsWith('/components/')
  )
    delete headers.origin
  if ('sec-fetch-site' in headers) return headers
  const frame = request.frame()
  const navigation = request.isNavigationRequest()
  const initiator = initiatorOf(request, moved.has(frame))
  if (navigation) moved.add(frame)
  const from = initiator ? new URL(initiator) : null
  const dest = frame.parentFrame() ? 'iframe' : 'document'
  return {
    ...headers,
    'sec-fetch-site': siteRelation(from, new URL(request.url())),
    'sec-fetch-mode': navigation ? 'navigate' : 'no-cors',
    'sec-fetch-dest': navigation ? dest : request.resourceType(),
  }
}
