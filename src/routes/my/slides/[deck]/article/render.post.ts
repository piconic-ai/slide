import { csrf } from 'hono/csrf'
import { requireOwner } from '../../../../../auth/owner-middleware'
import { checkBody } from '../../../../../articles/article'
import { renderArticlePane } from '../../../../../articles/viewer-preview-routes'
import {
  deckPathSchema,
  ownDeck,
  ArticleEnv,
  reply,
  defineHandler,
} from '../../../../../articles/shared-routes'

/**
 * The article as the viewer draws it, from the text sent, as HTML for the
 * page to put beside the box. Reads only; nothing is saved.
 */
export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const owner = c.get('owner')
    const deck = await ownDeck(c, owner, param.deck)
    if (!deck) return reply(c, 404, { error: 'not_found' })
    const form = await c.req.parseBody()
    const checked = checkBody(typeof form.body === 'string' ? form.body : '', {
      publishing: false,
    })
    if (typeof form.body !== 'string')
      return reply(c, 400, { error: 'invalid' })
    if (!checked.ok) return reply(c, 400, { error: checked.reason })
    c.header('Cache-Control', 'private, no-store')
    return c.html(await renderArticlePane(c, deck, owner, checked.body))
  },
)
