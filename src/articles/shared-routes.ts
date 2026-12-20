import { z } from 'zod'
import { privatePage } from '../site/private-page-routes'
import type { Context } from 'hono'
import { createFactory } from 'hono/factory'
import { raw } from 'hono/html'
import type { Owner } from '../auth/owner-session'
import { ownDeckName } from '../decks/own-decks'
import { listOwnDecks } from '../decks/own-decks-store'
import { deckTitles, homePagePolicy, notFoundBody } from '../decks/pages'
import { resolveDeck } from '../decks/store'
import { contentBaseOf } from '../preview/config'
import { langOf } from '../site/lang'
import { checkBody, editingBody } from './article'
import {
  editBody,
  editTitle,
  type EditNotice,
  type EditView,
} from './edit-page'
import { readArticle } from './store'
import { renderArticlePane } from './viewer-preview-routes'

export type ArticleEnv = { Bindings: Env; Variables: { owner: Owner } }

/** Typed with the owner the routes' middleware puts on the request. */
export const { defineHandler } = createFactory<ArticleEnv>()

export const now = () => Math.floor(Date.now() / 1000)

export type Deck = Readonly<{ id: string; slug: string }>

export async function showEditor(
  c: Context<ArticleEnv>,
  deck: Deck,
  owner: Owner,
  input: Readonly<{
    /** The text the author has in the box; none: what is kept. */
    body: string | null
    /**
     * The revision the text was written on (the page's own, carried by the
     * form). Left out, the stored one: the page was just opened. It is never
     * swapped for the stored one when the form came from a screen that is
     * behind, or the text would be saved over what another tab kept.
     */
    known?: number | null
    notice: EditNotice | null
    status: 200 | 400 | 409
  }>,
) {
  const lang = langOf(c)
  const [article, [summary]] = await Promise.all([
    readArticle(c.env.DB, deck.id),
    listOwnDecks(c.env.DB, owner.userId, deck.slug),
  ])
  const kept = editingBody(article)
  const body = input.body ?? kept
  const contentBase = contentBaseOf(c.env)
  // A text over the limit is only shown back to be shortened, never parsed.
  const fits = checkBody(body, { publishing: false }).ok
  const view: EditView = {
    slug: deck.slug,
    deckName: summary ? ownDeckName(summary) : deck.slug,
    article,
    body,
    revision:
      input.known === undefined ? (article?.revision ?? null) : input.known,
    // The side preview is drawn on the page, from the text in the box.
    pane: fits ? raw(await renderArticlePane(c, deck, owner, body)) : null,
    notice: input.notice,
  }
  return privatePage(
    c,
    editTitle(lang),
    editBody(view, lang),
    input.status,
    'wide',
    homePagePolicy(contentBase),
  )
}

export const deckPathSchema = z.object({ deck: z.string() })

/** The slides of the signed-in author, or the same 404 for any other. */
export async function ownDeck(
  c: Context<ArticleEnv>,
  owner: Owner,
  value: string,
) {
  const deck = await resolveDeck(c.env.DB, owner.userId, value)
  return deck && !deck.deleted ? deck : null
}

export const notFound = (c: Context<ArticleEnv>) =>
  privatePage(
    c,
    deckTitles(langOf(c)).notFoundTitle,
    notFoundBody(langOf(c)),
    404,
  )

/** The small answers the page's script reads. */
export const reply = (
  c: Context<ArticleEnv>,
  status: 200 | 400 | 404 | 409,
  data: object,
) => c.json(data, status, { 'Cache-Control': 'private, no-store' })
