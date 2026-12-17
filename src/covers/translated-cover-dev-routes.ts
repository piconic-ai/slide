import type { Lang } from '../site/i18n'
import { readTranslatedImageShotMemo } from './translated-image-shot'

function localCopy(response: Response): Response {
  const copy = response.clone()
  // Miniflare rejects 503. Only the stored memo needs a different status.
  return copy.status === 503
    ? new Response(copy.body, { headers: copy.headers })
    : copy
}

async function localHit(
  hit: Response | undefined,
  language: Lang,
): Promise<Response | null> {
  if (hit?.status !== 200 || !hit.body) return null
  const type = hit.headers.get('Content-Type')
  if (type === 'image/jpeg') return hit
  if (type !== 'application/json') return null
  const body = await hit.text()
  const memo = readTranslatedImageShotMemo(body, Date.now(), language)
  if (!memo || memo.kind === 'total') return null
  const status = memo.kind === 'unavailable' ? 503 : 200
  return new Response(body, { status, headers: hit.headers })
}

export async function withLocalCoverCache(
  origin: string,
  url: string,
  language: Lang,
  miss: () => Promise<Response>,
): Promise<Response> {
  const host = URL.parse(origin)?.hostname
  if (host !== 'localhost' && host !== '127.0.0.1' && host !== '[::1]')
    return miss()

  let cache: Cache
  try {
    cache = await caches.open('translated-cover-shots-dev')
    const hit = await localHit(await cache.match(url), language)
    if (hit) return hit
  } catch {
    return miss()
  }

  const response = await miss()
  const control = response.headers.get('Cache-Control')
  if (!response.body || !control?.startsWith('public,')) return response
  try {
    await cache.put(url, localCopy(response))
  } catch {
    // A failed write must not spend another capture allowance.
  }
  return response
}
