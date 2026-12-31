import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { viewerCitations } from '../../../../share/viewer-citations'
import {
  viewerSameCommunityFrame,
  viewerSameEventFrame,
} from '../../../../share/viewer-recommendations-frame'
import type { Lang } from '../../../../site/i18n'
import { langOf } from '../../../../site/lang'
import { currentOwner } from '../../../../auth/owner-middleware'
import { toViewerCitations } from '../../../../citations/cards'
import { readViewerCitations } from '../../../../citations/store'
import { communityTitleTranslation } from '../../../../communities/handle-routes'
import { deckSlugSchema, type DeckSlug } from '../../../../decks/deck-id'
import { listDeckEvents } from '../../../../events/store'
import { contentBaseOf } from '../../../../preview/config'
import { readOwnerDeck } from '../../../../preview/owner-view-store'
import { handleSchema, type Handle } from '../../../../share/handle'
import {
  markViewerCards,
  viewerCardSources,
} from '../../../../share/list-title-translation'
import { readHandleOwner, readSharedDeployment } from '../../../../share/store'
import { readViewerTalks } from '../../../../share/viewer-talks-store'
import { toViewerTalks, type ViewerTalks } from '../../../../share/viewer-talks'
import { withKeptTitles } from '../../../../share/kept-titles-store'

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

/** The other talks with the titles that are kept for this reader (F53-AC18). */
async function inTheirLanguage(env: Env, talks: ViewerTalks, lang: Lang) {
  const [sameEvent, sameCommunity] = await withKeptTitles(
    env,
    [{ slides: talks.sameEvent }, { slides: talks.sameCommunity }],
    lang,
  )
  return {
    ...talks,
    sameEvent: sameEvent!.slides,
    sameCommunity: sameCommunity!.slides,
  }
}

export default defineHandler({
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
  const lang = langOf(c)
  const [talks, translation] = await Promise.all([
    inTheirLanguage(c.env, toViewerTalks(recommendations, cards), lang),
    preview
      ? undefined
      : communityTitleTranslation(c.env, viewerCardSources(cards), lang),
  ])
  const isTranslating = c.req.query('translate') === '1'
  const marked = markViewerCards(cards, translation, isTranslating)
  const fragments = await Promise.all([
    viewerCitations(marked.citations, lang, marked.notice),
    viewerSameEventFrame(talks, lang),
    viewerSameCommunityFrame(talks, lang),
  ])
  return { html: fragments.join('') }
})
