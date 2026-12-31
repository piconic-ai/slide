import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { viewerCitations } from '../../../../share/viewer-citations'
import {
  viewerSameCommunityFrame,
  viewerSameEventFrame,
  viewerTalksNames,
} from '../../../../share/viewer-recommendations-frame'
import type { Lang } from '../../../../site/i18n'
import { langOf } from '../../../../site/lang'
import { afterAnswer } from '../../../../app/after-answer'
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
import type { KeptCovers } from '../../../../share/cover'
import {
  readKeptCovers,
  withKeptSlides,
} from '../../../../share/kept-list-store'
import { readShownWords } from '../../../../translations/words-shared-routes'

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

/** The other talks with the titles and covers that are kept for this reader (F53-AC18). */
async function inTheirLanguage(env: Env, talks: ViewerTalks, lang: Lang) {
  const [sameEvent, sameCommunity] = await withKeptSlides(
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
  const cardsIn = (kept?: KeptCovers) =>
    toViewerCitations(citations, base, citations.counts, kept)
  const cards = cardsIn()
  const lang = langOf(c)
  const others = toViewerTalks(recommendations, cards)
  const name = preview ? [] : viewerTalksNames(others)
  const sources = viewerCardSources(cards)
  const [talks, words, translation, kept] = await Promise.all([
    // An author who looks at slides ahead sees all of the page in its own words.
    preview ? others : inTheirLanguage(c.env, others, lang),
    readShownWords(c.env, afterAnswer(c), { name }, lang),
    preview ? undefined : communityTitleTranslation(c.env, sources, lang),
    preview ? undefined : readKeptCovers(c.env, sources, lang),
  ])
  const isTranslating = c.req.query('translate') === '1'
  const marked = markViewerCards(cardsIn(kept), translation, isTranslating)
  const fragments = await Promise.all([
    viewerCitations(marked.citations, lang, marked.notice),
    viewerSameEventFrame(talks, lang, words),
    viewerSameCommunityFrame(talks, lang, words),
  ])
  return { html: fragments.join('') }
})
