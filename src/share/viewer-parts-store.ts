import { listShownLinks } from '../links/link-page-store'
import { listLinks, type StoredLink } from '../links/store'
import { readProfile } from '../profile/store'
import { listDeckEvents } from '../events/store'

/**
 * A related link as the viewer shows it: with the path of the page of links
 * its slide is listed on, while that page shows (F45-AC18).
 */
export type ViewerLink = StoredLink & Readonly<{ pagePath?: string }>

export async function listViewerLinks(
  database: D1Database,
  deckId: string,
): Promise<readonly ViewerLink[]> {
  const stored = await listLinks(database, deckId)
  if (stored.length === 0) return []
  const shown = await listShownLinks(database, deckId)
  const paths = new Map(shown.map((link) => [link.linkId, link.path]))
  return stored.map((link) => {
    const pagePath = paths.get(link.id)
    return pagePath ? { ...link, pagePath } : link
  })
}

export async function readViewerParts(
  database: D1Database,
  deck: Readonly<{ deckId: string; ownerUserId: string }>,
) {
  const [author, links, events] = await Promise.all([
    readProfile(database, deck.ownerUserId),
    listViewerLinks(database, deck.deckId),
    listDeckEvents(database, deck.deckId),
  ])
  return { author, links, events }
}
