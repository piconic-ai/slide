// Runs in a version's frame, when the viewer asks it to keep the version
// (OFFLINE_MESSAGE.register). It registers the version's worker and makes
// sure the page on screen is on the disk. It never throws: a browser that
// cannot do this leaves the slides as they are.
import {
  isHandledRequest,
  KEEP_MESSAGE,
  KEEP_URL_LIMIT,
  STORED_AT_HEADER,
  VERSION_CACHE,
  VERSION_WORKER_PATH,
  type OfflineState,
} from './limits'

const WAIT_MS = 15_000

/** Gives up on a promise that never settles; a worker that cannot start leaves the frame waiting. */
const within = <T>(work: Promise<T>) =>
  Promise.race([
    work,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('timeout')), WAIT_MS),
    ),
  ])

/** Requests that the version worker can keep, with the same keys as Cache Storage. */
function collectLoaded(wanted: Set<string>) {
  const urls = [
    location.href,
    ...performance.getEntriesByType('resource').map((entry) => entry.name),
  ]
  for (const url of urls) {
    if (!url.startsWith(location.origin + '/')) continue
    if (!isHandledRequest({ method: 'GET', url }, location.origin)) continue
    const key = new URL(url)
    key.hash = ''
    wanted.add(key.href)
  }
}

/** An active worker may take as long as the slowest asset to acknowledge the batch. */
function keep(
  worker: ServiceWorker,
  urls: readonly string[],
  signal: AbortSignal,
) {
  return new Promise<boolean>((resolve) => {
    const channel = new MessageChannel()
    const finish = (ok: boolean) => {
      channel.port1.close()
      worker.removeEventListener('statechange', changed)
      signal.removeEventListener('abort', stop)
      resolve(ok)
    }
    const stop = () => finish(false)
    const changed = () => {
      if (worker.state === 'redundant') stop()
    }
    if (signal.aborted || worker.state === 'redundant') return stop()
    signal.addEventListener('abort', stop, { once: true })
    worker.addEventListener('statechange', changed)
    channel.port1.onmessageerror = stop
    channel.port1.onmessage = (event: MessageEvent) => {
      const result = event.data as {
        failed?: unknown
        kept?: unknown
        notFound?: unknown
      } | null
      const absent = result?.notFound ?? 0
      finish(
        result?.failed === 0 &&
          typeof absent === 'number' &&
          Number.isSafeInteger(absent) &&
          absent >= 0 &&
          absent <= urls.length &&
          result.kept === urls.length - absent,
      )
    }
    try {
      worker.postMessage({ type: KEEP_MESSAGE, urls }, [channel.port2])
    } catch {
      stop()
    }
  })
}

/** Whether the page on screen is kept, with the time it was fetched at. */
async function pageIsKept(cache: Cache, url: string) {
  const kept = await cache.match(url, { ignoreVary: true })
  const storedAt = kept?.headers.get(STORED_AT_HEADER)
  return !!storedAt && Number.isFinite(Number(storedAt))
}

/** A second registration can discover assets while an earlier write is still pending. */
async function keepLoaded(
  worker: ServiceWorker,
  wanted: Set<string>,
  signal: AbortSignal,
): Promise<OfflineState> {
  const cache = await caches.open(VERSION_CACHE)
  const kept = new Set((await cache.keys()).map((key) => key.url))
  const page = new URL(location.href)
  page.hash = ''
  if (!(await pageIsKept(cache, page.href))) kept.delete(page.href)
  collectLoaded(wanted)
  do {
    const missing = [...wanted]
      .filter((url) => !kept.has(url))
      .slice(0, KEEP_URL_LIMIT)
    if (missing.length && !(await keep(worker, missing, signal)))
      return 'unsupported'
    for (const url of missing) kept.add(url)
    if (!(await pageIsKept(cache, page.href)) || signal.aborted)
      return 'unsupported'
  } while ([...wanted].some((url) => !kept.has(url)))
  return 'stored'
}

async function storeVersion(
  wanted: Set<string>,
  signal: AbortSignal,
): Promise<OfflineState> {
  try {
    if (!('serviceWorker' in navigator) || !('caches' in window))
      return 'unsupported'
    await navigator.serviceWorker.register(VERSION_WORKER_PATH, { scope: '/' })
    const ready = await within(navigator.serviceWorker.ready)
    if (!ready.active || signal.aborted) return 'unsupported'
    return await keepLoaded(ready.active, wanted, signal)
  } catch {
    return 'unsupported'
  }
}

let pending: { wanted: Set<string>; work: Promise<OfflineState> } | undefined

/** The immediate request and the frame's load event may ask for the same batch. */
export function startFrame(): Promise<OfflineState> {
  const wanted = pending?.wanted ?? new Set<string>()
  collectLoaded(wanted)
  if (pending) return pending.work
  const controller = new AbortController()
  const leave = () => {
    pending = undefined
    controller.abort()
  }
  window.addEventListener('pagehide', leave, { once: true })
  const work = storeVersion(wanted, controller.signal).finally(() => {
    window.removeEventListener('pagehide', leave)
    if (pending?.work === work) pending = undefined
  })
  pending = { wanted, work }
  return work
}
