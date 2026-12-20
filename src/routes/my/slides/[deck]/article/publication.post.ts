import { routeOf } from '@/zero/shared'
import { privatePage } from '../../../../../site/private-page-routes'
import type { Context } from 'hono'
import { csrf } from 'hono/csrf'
import { requireOwner } from '../../../../../auth/owner-middleware'
import type { Owner } from '../../../../../auth/owner-session'
import { MAX_CITATIONS } from '../../../../../citations/citation'
import { recordFrom } from '../../../../../metrics/record-routes'
import { langOf } from '../../../../../site/lang'
import {
  checkBody,
  publicationOf,
  revisionOf,
} from '../../../../../articles/article'
import { editTitle, refusalBody } from '../../../../../articles/edit-page'
import { linkedShareUrls, parseArticle } from '../../../../../articles/markdown'
import {
  keepArticle,
  readArticle,
  unpublishArticle,
} from '../../../../../articles/store'
import { readHandle } from '../../../../../share/store'
import {
  deckPathSchema,
  ownDeck,
  ArticleEnv,
  notFound,
  Deck,
  now,
  defineHandler,
} from '../../../../../articles/shared-routes'

/** Publishes the kept text of a draft, with the links it makes. */
async function publishKept(
  c: Context<ArticleEnv>,
  deck: Deck,
  owner: Owner,
  body: string,
  known: number,
) {
  const checked = checkBody(body, { publishing: true })
  if (!checked.ok) return 'empty' as const
  const handle = await readHandle(c.env.DB, owner.userId)
  const links = linkedShareUrls(parseArticle(checked.body), c.env.PUBLIC_ORIGIN)
  return keepArticle(c.env.DB, {
    deckId: deck.id,
    body: checked.body,
    status: 'published',
    citations: links
      .filter((link) => !(link.handle === handle && link.slug === deck.slug))
      .slice(0, MAX_CITATIONS),
    now: now(),
    expectedRevision: known,
  })
}

/**
 * Publishing the saved article, or stopping it, from the slide's page. Both
 * act on what is kept, not on any box, at the revision the page was drawn at:
 * a page that is behind is refused with 409, and nothing changes.
 */
export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const owner = c.get('owner')
    const lang = langOf(c)
    const deck = await ownDeck(c, owner, param.deck)
    if (!deck) return notFound(c)
    const form = await c.req.parseBody()
    const action = publicationOf(form.action)
    const known = revisionOf(form.revision)
    const current = await readArticle(c.env.DB, deck.id)
    const refuse = (reason: 'stale' | 'empty', status: 400 | 409) =>
      privatePage(
        c,
        editTitle(lang),
        refusalBody(deck.slug, reason, lang),
        status,
      )
    // A button that fits no state of the article is one of an old page.
    const fits =
      action === 'publish'
        ? current?.status === 'draft'
        : action === 'unpublish' && current?.status === 'published'
    if (!current || !fits || known === undefined || known === null)
      return refuse('stale', 409)
    const kept =
      action === 'publish'
        ? await publishKept(c, deck, owner, current.body, known)
        : await unpublishArticle(c.env.DB, {
            deckId: deck.id,
            known,
            now: now(),
          })
    if (kept === 'empty') return refuse('empty', 400)
    if (kept === 'not_kept') return refuse('stale', 409)
    if (action === 'publish')
      recordFrom(c, { name: 'article_published', deckId: deck.id })
    return c.redirect(
      routeOf('GET /my/slides/:deck', { params: { deck: deck.slug } }),
      303,
    )
  },
)
