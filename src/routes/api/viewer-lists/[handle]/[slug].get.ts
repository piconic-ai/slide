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
import {
  toViewerCitations,
  type SourcedCard,
  type SourcedCitations,
} from '../../../../citations/cards'
import { readViewerCitations } from '../../../../citations/store'
import { communityTitleTranslation } from '../../../../communities/handle-routes'
import { deckSlugSchema, type DeckSlug } from '../../../../decks/deck-id'
import { listDeckEvents } from '../../../../events/store'
import { readOwnerDeck } from '../../../../preview/owner-view-store'
import { handleSchema, type Handle } from '../../../../share/handle'
import {
  markViewerCards,
  viewerCardSources,
} from '../../../../share/list-title-translation'
import { readHandleOwner, readSharedDeployment } from '../../../../share/store'
import { readViewerTalks } from '../../../../share/viewer-talks-store'
import { toViewerTalks, type ViewerTalks } from '../../../../share/viewer-talks'
import { readKeptSlides } from '../../../../share/kept-list-store'
import { inLanguage, type ShownSlide } from '../../../../site/shown-slide'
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

type Lists = Readonly<{ talks: ViewerTalks; cards: SourcedCitations }>

/** All the slides with the titles and covers that are kept for this reader (F53-AC18). */
async function inTheirLanguage(env: Env, { talks, cards }: Lists, lang: Lang) {
  const { cites, citedBy } = cards
  const slides = [
    ...talks.sameEvent,
    ...talks.sameCommunity,
    ...[...cites.shown, ...citedBy.shown].map((card) => card.slide),
  ]
  const kept = await readKeptSlides(env, slides, lang)
  const told = <S extends ShownSlide>(slide: S) => inLanguage(slide, kept)
  const shown = (card: SourcedCard) => ({ ...card, slide: told(card.slide) })
  return {
    talks: {
      ...talks,
      sameEvent: talks.sameEvent.map(told),
      sameCommunity: talks.sameCommunity.map(told),
    },
    cards: {
      cites: { ...cites, shown: cites.shown.map(shown) },
      citedBy: { ...citedBy, shown: citedBy.shown.map(shown) },
    },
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
  const cards = toViewerCitations(citations, citations.counts)
  const lang = langOf(c)
  const lists = { talks: toViewerTalks(recommendations, cards), cards }
  const name = preview ? [] : viewerTalksNames(lists.talks)
  const sources = viewerCardSources(cards)
  const [shown, words, translation] = await Promise.all([
    // An author who looks at slides ahead sees all of the page in its own words.
    preview ? lists : inTheirLanguage(c.env, lists, lang),
    readShownWords(c.env, afterAnswer(c), { name }, lang),
    preview ? undefined : communityTitleTranslation(c.env, sources, lang),
  ])
  const { talks } = shown
  const isTranslating = c.req.query('translate') === '1'
  const marked = markViewerCards(shown.cards, translation, isTranslating)
  const fragments = await Promise.all([
    viewerCitations(marked.citations, lang, marked.notice),
    viewerSameEventFrame(talks, lang, words),
    viewerSameCommunityFrame(talks, lang, words),
  ])
  return { html: fragments.join('') }
})
