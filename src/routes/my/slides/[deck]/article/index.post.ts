import { routeOf } from '@/zero/shared'
import type { Context } from 'hono'
import { csrf } from 'hono/csrf'
import { requireOwner } from '../../../../../auth/owner-middleware'
import type { Owner } from '../../../../../auth/owner-session'
import { MAX_CITATIONS } from '../../../../../citations/citation'
import {
  buttonOf,
  checkBody,
  isStale,
  normalizeBody,
  revisionOf,
} from '../../../../../articles/article'
import { linkedShareUrls, parseArticle } from '../../../../../articles/markdown'
import {
  discardPendingEdit,
  keepArticle,
  readArticle,
} from '../../../../../articles/store'
import { readHandle } from '../../../../../share/store'
import { showViewerPreview } from '../../../../../articles/viewer-preview-routes'
import {
  deckPathSchema,
  ownDeck,
  ArticleEnv,
  notFound,
  Deck,
  showEditor,
  now,
  defineHandler,
} from '../../../../../articles/shared-routes'

/** What a form sent: the text in the box, the revision it loaded, the button. */
type Sent = Readonly<{
  body: string | null
  known: number | null | undefined
  asked: string
}>

/**
 * The editing page again, or the preview, with the text that was sent. The
 * page keeps the revision the text was written on; when the article has moved
 * on since (another tab, or an agent), the page says so and keeps no autosave,
 * so the text in the box is never saved over what was kept meanwhile.
 */
async function showText(
  c: Context<ArticleEnv>,
  deck: Deck,
  owner: Owner,
  sent: Sent,
) {
  const { body, asked } = sent
  // A text too long to keep is not drawn either: it is as long as it is
  // allowed to be wherever it is sent.
  if (body !== null && !checkBody(body, { publishing: false }).ok)
    return showEditor(c, deck, owner, {
      body,
      known: sent.known ?? null,
      notice: 'too_long',
      status: 400,
    })
  // The preview is the viewer itself, drawn from the text sent and saving
  // nothing; its way back carries the revision along.
  if (asked === 'preview' && body !== null)
    return showViewerPreview(
      c,
      deck,
      owner,
      normalizeBody(body),
      sent.known ?? null,
    )
  const current = await readArticle(c.env.DB, deck.id)
  const behind =
    sent.known === undefined || isStale(sent.known, current?.revision ?? null)
  return showEditor(c, deck, owner, {
    body,
    known: sent.known ?? null,
    notice: behind ? 'stale' : null,
    status: 200,
  })
}

/** Publishes the text, or updates a publication with it, with its links. */
async function publishText(
  c: Context<ArticleEnv>,
  deck: Deck,
  owner: Owner,
  sent: Sent,
  action: 'update',
) {
  const checked = checkBody(sent.body ?? '', { publishing: true })
  if (!checked.ok)
    return showEditor(c, deck, owner, {
      body: sent.body,
      known: sent.known ?? null,
      notice: checked.reason,
      status: 400,
    })
  const [current, handle] = await Promise.all([
    readArticle(c.env.DB, deck.id),
    readHandle(c.env.DB, owner.userId),
  ])
  // Updating needs a publication to update.
  const fits = current?.status === 'published'
  // Updating with the text the publication already holds changes nothing.
  if (
    current?.status === 'published' &&
    current.draftBody === null &&
    current.body === checked.body &&
    sent.known === current.revision
  )
    return c.redirect(
      routeOf('GET /my/slides/:deck/article', {
        params: { deck: deck.slug },
        query: { result: 'updated' },
      }),
      303,
    )
  const links = linkedShareUrls(parseArticle(checked.body), c.env.PUBLIC_ORIGIN)
  const kept =
    fits && sent.known !== undefined
      ? await keepArticle(c.env.DB, {
          deckId: deck.id,
          body: checked.body,
          status: 'published',
          // A link to the article's own slides is no citation. At most as
          // many as a version keeps; the rest are cut.
          citations: links
            .filter(
              (link) => !(link.handle === handle && link.slug === deck.slug),
            )
            .slice(0, MAX_CITATIONS),
          now: now(),
          expectedRevision: sent.known,
        })
      : 'not_kept'
  if (kept === 'not_kept')
    return showEditor(c, deck, owner, {
      body: sent.body,
      known: sent.known ?? null,
      notice: 'stale',
      status: 409,
    })
  return c.redirect(
    routeOf('GET /my/slides/:deck/article', {
      params: { deck: deck.slug },
      query: { result: 'updated' },
    }),
    303,
  )
}

/** Drops the pending edit, at the revision the page was on. */
async function discardEdit(
  c: Context<ArticleEnv>,
  deck: Deck,
  owner: Owner,
  sent: Sent,
) {
  const kept =
    sent.known === undefined || sent.known === null
      ? 'not_kept'
      : await discardPendingEdit(c.env.DB, {
          deckId: deck.id,
          known: sent.known,
          now: now(),
        })
  if (kept === 'not_kept')
    return showEditor(c, deck, owner, {
      body: sent.body,
      known: sent.known ?? null,
      notice: 'stale',
      status: 409,
    })
  return c.redirect(
    routeOf('GET /my/slides/:deck/article', {
      params: { deck: deck.slug },
      query: { result: 'discarded' },
    }),
    303,
  )
}

export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const owner = c.get('owner')
    // Unknown, foreign and deleted decks look the same; nothing is written.
    const deck = await ownDeck(c, owner, param.deck)
    if (!deck) return notFound(c)
    const form = await c.req.parseBody()
    const sent: Sent = {
      body: typeof form.body === 'string' ? form.body : null,
      known: revisionOf(form.revision),
      asked: String(form.action ?? ''),
    }
    if (sent.asked === 'write' || sent.asked === 'preview')
      return showText(c, deck, owner, sent)
    const action = buttonOf(sent.asked)
    if (action === 'update') return publishText(c, deck, owner, sent, action)
    if (action === 'discard') return discardEdit(c, deck, owner, sent)
    return showEditor(c, deck, owner, {
      body: sent.body,
      known: sent.known ?? null,
      notice: null,
      status: 400,
    })
  },
)
