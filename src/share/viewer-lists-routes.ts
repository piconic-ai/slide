import { Hono } from 'hono'
import { defineHandler } from '../app/handler-routes'
import { z } from 'zod'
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
import { markViewerCards, viewerCardSources } from './list-title-translation'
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

viewerListsRoutes.get(
  '/:handle/:slug',
  defineHandler({
    param: z.object({ handle: z.string(), slug: z.string() }),
    response: z.strictObject({ html: z.string() }),
  })(async (c, { param }) => {
    c.header('Cache-Control', 'private, no-store')
    const handle = handleSchema.safeParse(param.handle)
    const slug = deckSlugSchema.safeParse(param.slug)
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
    const translation = preview
      ? undefined
      : await communityTitleTranslation(
          c.env,
          viewerCardSources(cards, talks),
          lang,
        )
    const hold = c.req.query('hold') === '1'
    const marked = markViewerCards(cards, talks, translation, hold)
    const fragments = await Promise.all([
      viewerCitations(marked.citations, lang, marked.notice),
      viewerSameEventFrame(marked.talks, lang, marked.notice === 'same-event'),
      viewerSameCommunityFrame(
        marked.talks,
        lang,
        marked.notice === 'same-community',
      ),
    ])
    return { html: fragments.join('') }
  }),
)
