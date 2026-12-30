import { routeOf } from '@/zero/shared'
import type { GatheringAfter } from './home-posters'

/**
 * Puts the next posters after those in `list` (F44-AC39) and says where the
 * ones after them begin. They come drawn by the service, as the first ones did.
 */
export async function addPosters(
  list: Element,
  after: GatheringAfter,
): Promise<GatheringAfter | null> {
  const address = routeOf('GET /api/home/posters', {
    query: {
      at: String(after.at),
      key: after.key,
      titles: document.documentElement.lang,
    },
  })
  const response = await fetch(address, { credentials: 'same-origin' })
  if (!response.ok) throw new Error(`The posters answered ${response.status}`)
  const { html, next } = (await response.json()) as Readonly<{
    html: string
    next: GatheringAfter | null
  }>
  const drawn = document.createElement('template')
  drawn.innerHTML = html
  ;(list as ParentNode).append(drawn.content)
  return next
}

/** Whether a slide stands on one of the posters of the page (F44-AC43). */
export const onPoster = (href: string) =>
  document.querySelector(`.poster-slides a[href="${CSS.escape(href)}"]`) !==
  null
