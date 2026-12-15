import { Hono } from 'hono'
import { viewerCitations } from './viewer-citations'
import {
  viewerSameCommunityFrame,
  viewerSameEventFrame,
} from './viewer-recommendations-frame'
import { langOf } from '../site/lang'
import { currentOwner } from '../auth/owner-middleware'
import { toViewerCitations } from '../citations/cards'
import { readViewerCitations } from '../citations/store'
import { communityTitleTranslation } from '../communities/handle-routes'
import { deckSlugSchema, type DeckSlug } from '../decks/deck-id'
import { listDeckEvents } from '../events/store'
import { contentBaseOf } from '../preview/config'
import { readOwnerDeck } from '../preview/owner-view-store'
import { handleSchema, type Handle } from './handle'
import { readHandleOwner, readSharedDeployment } from './store'
import { readViewerTalks } from './viewer-talks-store'
import { toViewerTalks } from './viewer-talks'

export const viewerListsRoutes = new Hono<{ Bindings: Env }>()

async function visibleDeck(
  database: D1Database,
  handle: Handle,
  slug: DeckSlug,
  version: string,
  preview: boolean,
  viewer: string | null,
) {
  if (preview) {
    if (!viewer || (await readHandleOwner(database, handle)) !== viewer)
      return null
    const deck = await readOwnerDeck(database, {
      ownerUserId: viewer,
      slug,
      requested: version,
    })
    return deck?.versions.some((v) => v.id === version) ? deck.deckId : null
  }
  const shared = await readSharedDeployment(database, handle, slug)
  return shared?.id === version ? shared.deckId : null
}

viewerListsRoutes.get('/:handle/:slug', async (c) => {
  c.header('Cache-Control', 'private, no-store')
  const handle = handleSchema.safeParse(c.req.param('handle'))
  const slug = deckSlugSchema.safeParse(c.req.param('slug'))
  const version = c.req.query('version')
  if (!handle.success || !slug.success || !version) return c.notFound()
  const db = c.env.DB
  const preview = c.req.query('preview') === '1'
  const viewer =
    (await currentOwner(c, { allowSuspended: true }))?.userId ?? null
  const deckId = await visibleDeck(
    db,
    handle.data,
    slug.data,
    version,
    preview,
    viewer,
  )
  if (!deckId) return c.notFound()
  const [citations, recommendations] = await Promise.all([
    readViewerCitations(
      db,
      { deckId, deploymentId: version, handle: handle.data, slug: slug.data },
      viewer,
    ),
    listDeckEvents(db, deckId).then((events) =>
      readViewerTalks(db, { deckId, events, viewer }),
    ),
  ])
  const base = contentBaseOf(c.env)
  const cards = toViewerCitations(citations, base, citations.counts)
  const talks = toViewerTalks(recommendations, cards, base)
  const lang = langOf(c)
  const shown = [
    ...cards.cites.shown,
    ...cards.citedBy.shown,
    ...talks.sameEvent,
    ...talks.sameCommunity,
  ]
  const translation = preview
    ? undefined
    : await communityTitleTranslation(
        c.env,
        shown.map((card) => card.source),
        lang,
      )
  const mark = ({ source, ...card }: (typeof shown)[number]) => ({
    ...card,
    translation: translation?.titles.get(source.deploymentId),
  })
  const markedTalks = {
    event: talks.event,
    sameEvent: talks.sameEvent.map(mark),
    sameCommunity: talks.sameCommunity.map(mark),
  }
  const fragments = await Promise.all([
    viewerCitations(
      {
        cites: { ...cards.cites, shown: cards.cites.shown.map(mark) },
        citedBy: { ...cards.citedBy, shown: cards.citedBy.shown.map(mark) },
      },
      lang,
    ),
    viewerSameEventFrame(markedTalks, lang),
    viewerSameCommunityFrame(markedTalks, lang),
  ])
  return c.json({ html: fragments.join('') })
})
