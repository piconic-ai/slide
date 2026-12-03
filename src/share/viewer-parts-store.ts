import { listShownLinks } from '../links/link-page-store'
import { listLinks, type StoredLink } from '../links/store'
import { readProfile } from '../profile/store'
import { listDeckEvents } from '../events/store'

/**
 * A related link as the viewer shows it: with the path of the page of links
 * its slide is listed on, while that page shows (F45-AC18).
 */
export type ViewerLink = StoredLink & Readonly<{ pagePath?: string }>

export async function readViewerParts(
  database: D1Database,
  deck: Readonly<{ deckId: string; ownerUserId: string }>,
) {
  // Which links have a page is asked only of a slide that has links, so a
  // slide with none costs the query nothing (src/cost/per-use.test.ts).
  const linksAndPages = listLinks(database, deck.deckId).then(
    async (stored) => ({
      stored,
      shown:
        stored.length > 0 ? await listShownLinks(database, deck.deckId) : [],
    }),
  )
  const [author, { stored, shown }, events] = await Promise.all([
    readProfile(database, deck.ownerUserId),
    linksAndPages,
    listDeckEvents(database, deck.deckId),
  ])
  const paths = new Map(shown.map((link) => [link.linkId, link.path]))
  const links: readonly ViewerLink[] = stored.map((link) => {
    const pagePath = paths.get(link.id)
    return pagePath ? { ...link, pagePath } : link
  })
  return { author, links, events }
}
