import { readDeckMetadata } from '../../../../decks/metadata-store'
import {
  metadataViewOf,
  parseMetadataNotice,
} from '../../../../decks/metadata-form'
import { privatePage } from '../../../../site/private-page-routes'
import { bodyLength } from '../../../../articles/article'
import { readArticle } from '../../../../articles/store'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../../../auth/owner-middleware'
import { openingItemOf } from '../../../../decks/edit-items'
import { deckPageBody, deckPageTitle } from '../../../../decks/deck-page'
import { externalUrlOf } from '../../../../decks/own-decks'
import { coloursOf } from '../../../../decks/slide-colours'
import { coverUrl } from '../../../../share/cover'
import { deletionConfirmationOf } from '../../../../decks/deletion-confirmation'
import { listOwnDecks } from '../../../../decks/own-decks-store'
import {
  accountTitles,
  deckTitles,
  homePagePolicy,
  notFoundBody,
  signInPrompt,
} from '../../../../decks/pages'
import { parseSlugNotice } from '../../../../decks/slug-name'
import { canRenameDeck } from '../../../../decks/rename-store'
import { resolveDeck } from '../../../../decks/store'
import { slideDownloadLinks } from '../../../../exports/links'
import { exportVersions } from '../../../../exports/versions'
import { langOf } from '../../../../site/lang'
import { parseLinkRefusal } from '../../../../links/link'
import { listLinks } from '../../../../links/store'
import { listDeckEvents } from '../../../../events/store'
import { listShownLinks } from '../../../../links/link-page-store'
import { parseResult, pointedId } from '../../../../publication/panel'
import { readHandle } from '../../../../share/store'
import { contentBaseOf } from '../../../../preview/config'
import {
  readLatestReady,
  readPointedVersion,
  readPublication,
} from '../../../../publication/store'
import { readTakedown } from '../../../../publication/takedown-store'
import {
  deckPathSchema,
  deckNameOf,
  OwnDeckSummary,
  sourceViewOf,
  shareUrlOf,
  takedownOf,
} from '../../../../decks/shared-routes'

export default defineHandler({ param: deckPathSchema })(async (
  c,
  { param },
) => {
  const owner = await currentOwner(c)
  if (!owner) {
    const lang = langOf(c)
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang),
      401,
    )
  }
  const deck = await resolveDeck(c.env.DB, owner.userId, param.deck)
  const publication =
    deck && (await readPublication(c.env.DB, deck.id, owner.userId))
  const lang = langOf(c)
  const t = deckTitles(lang)
  // Unknown and foreign decks look the same.
  if (!deck || !publication)
    return privatePage(c, t.notFoundTitle, notFoundBody(lang), 404)
  const pointedDeployment = pointedId(publication)
  const contentBase = contentBaseOf(c.env)
  const [
    pointed,
    latest,
    handle,
    metadata,
    [summary],
    takedown,
    renamable,
    links,
    article,
    deckEvents,
    shown,
  ] = await Promise.all([
    pointedDeployment
      ? readPointedVersion(c.env.DB, deck.id, pointedDeployment)
      : null,
    readLatestReady(c.env.DB, deck.id),
    contentBase ? readHandle(c.env.DB, owner.userId) : null,
    readDeckMetadata(c.env.DB, deck.id, pointedDeployment),
    listOwnDecks(c.env.DB, owner.userId, deck.slug),
    readTakedown(c.env.DB, deck.id),
    canRenameDeck(c.env.DB, deck.id),
    listLinks(c.env.DB, deck.id),
    readArticle(c.env.DB, deck.id),
    listDeckEvents(c.env.DB, deck.id),
    listShownLinks(c.env.DB, deck.id),
  ])
  const name = metadata?.manual_title ?? deckNameOf(summary, deck.slug)
  return privatePage(
    c,
    deckPageTitle(lang),
    deckPageBody(
      {
        slug: deck.slug,
        name,
        look: {
          colours: summary?.colours ?? coloursOf(deck.id),
          // Only readers of a public slide are given its cover.
          coverUrl:
            summary?.isPublic && summary.shown && contentBase
              ? coverUrl(
                  contentBase,
                  summary.shown.deploymentId,
                  summary.shown.coverPath,
                )
              : null,
        },
        metadata: metadataViewOf(
          metadata,
          name,
          parseMetadataNotice(c.req.query('metadata')),
        ),
        ...sourceViewOf(summary, c.env.PUBLIC_ORIGIN, lang),
        authorshipVerified: c.req.query('authorship') === 'verified',
        handle,
        shareUrl:
          handle && shareUrlOf(handle, summary, deck.slug, c.env.PUBLIC_ORIGIN),
        deletionConfirm: deletionConfirmationOf(
          deck.slug,
          externalUrlOf(summary),
        ).shown,
        urlName: {
          renamable,
          notice: parseSlugNotice(c.req.query('slug')),
        },
        links: {
          list: links,
          notice: parseLinkRefusal(c.req.query('links')),
        },
        events: deckEvents,
        shown,
        article: article && { article, length: bodyLength(article.body) },
        publication: {
          state: publication,
          takedown: takedownOf(takedown),
          pointed,
          latest,
          result: parseResult(c.req.query('result')),
          delivery: contentBase !== null,
          now: Date.now(),
        },
        downloads: slideDownloadLinks(
          {
            slug: deck.slug,
            versions: exportVersions(publication.publication, pointed, latest),
            hasArticle: article !== null,
          },
          lang,
        ),
      },
      openingItemOf(c.req.query('item')),
      lang,
    ),
    200,
    'wide',
    homePagePolicy(contentBase).replace(
      "style-src 'unsafe-inline'",
      "style-src 'self'",
    ),
  )
})
