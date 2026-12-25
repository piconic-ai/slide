import { routeOf } from '@/zero/shared'
import { parseCoverFile } from '../covers/shot'
import type { Lang } from '../site/i18n'

export const translatedImagesEnabled = (flag: string) => flag === 'on'

const SMALL = /^\/covers\/small\/(\d+)\/([0-9a-f-]{36})\.webp$/i

/** The path of a cover in another language, as wide as the one in `src`. */
export function translatedImagePath(src: string, language: Lang) {
  const small = SMALL.exec(src)
  if (small)
    return routeOf('GET /covers/small/:width/:language/:file', {
      params: {
        width: small[1]!,
        language,
        file: `${small[2]!.toLowerCase()}.webp`,
      },
    })
  const match = /^\/covers\/([^/]+)$/.exec(src)
  const target = match && parseCoverFile(match[1])
  if (!target) return null
  return routeOf(`GET /covers/${language}/:rest`, {
    params: { rest: `${target.deploymentId.toLowerCase()}.jpg` },
  })
}

export function imageDistance(top: number, bottom: number, height: number) {
  const distance = Math.max(0, top - height, -bottom)
  return height > 0 && bottom > top && distance <= height ? distance : null
}

type Candidate = {
  kind: 'fetch' | 'decode'
  url: string
  distance: number | null
}

export function nextImages<T extends Candidate>(
  candidates: readonly T[],
  active: number,
) {
  const seen = new Set<string>()
  return candidates
    .filter((item): item is T & { distance: number } => item.distance !== null)
    .sort((a, b) => a.distance - b.distance)
    .filter(({ kind, url }) => {
      if (kind === 'decode') return true
      if (seen.has(url)) return false
      seen.add(url)
      return true
    })
    .slice(0, Math.max(0, 2 - active))
}

export function retryDelay(
  header: string | null,
  attempt: number,
): number | null {
  if (attempt >= 3 || header === null || !/^[0-9]+$/.test(header)) return null
  const delay = Number(header) * 1000
  // A timer overflow could turn a long delay into an immediate retry.
  return delay <= 2_147_483_647 ? delay : null
}

type ImageAction =
  | { kind: 'retry'; delayMs: number }
  | { kind: 'decode' }
  | { kind: 'original'; reason: 'ineligible' | 'failed' }

export function imageAction(
  status: number,
  after: string | null = null,
  attempt = 0,
): ImageAction {
  if (status === 503) {
    const delayMs = retryDelay(after, attempt)
    if (delayMs !== null) return { kind: 'retry', delayMs }
  }
  if (status === 200) return { kind: 'decode' }
  return { kind: 'original', reason: status === 204 ? 'ineligible' : 'failed' }
}
