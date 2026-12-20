import { z } from 'zod'
import { HTTPException } from 'hono/http-exception'
import { csrf } from 'hono/csrf'
import { requireOwner } from '../../../../../auth/owner-middleware'
import { checkBody, revisionOf } from '../../../../../articles/article'
import { autosaveArticle } from '../../../../../articles/store'
import {
  deckPathSchema,
  ownDeck,
  ArticleEnv,
  reply,
  now,
  defineHandler,
} from '../../../../../articles/shared-routes'

/**
 * Saves the text as the author types (see `autosaveArticle`): where readers
 * do not see it. The page's script sends the text and the revision it loaded;
 * the answer carries the next revision. A save from a screen that is behind
 * is refused with 409, and nothing is written.
 */
export default defineHandler({
  param: deckPathSchema,
  response: z.strictObject({
    revision: z.number().int(),
    pending: z.boolean(),
    savedAt: z.number().int(),
  }),
})(csrf(), requireOwner, async (c, { param }) => {
  const owner = c.get('owner')
  const deck = await ownDeck(c, owner, param.deck)
  if (!deck)
    throw new HTTPException(404, {
      res: reply(c, 404, { error: 'not_found' }),
    })
  const form = await c.req.parseBody()
  const known = revisionOf(form.revision)
  const checked = checkBody(typeof form.body === 'string' ? form.body : '', {
    publishing: false,
  })
  if (typeof form.body !== 'string' || known === undefined)
    throw new HTTPException(400, { res: reply(c, 400, { error: 'invalid' }) })
  if (!checked.ok)
    throw new HTTPException(400, {
      res: reply(c, 400, { error: checked.reason }),
    })
  const saved = await autosaveArticle(c.env.DB, {
    deckId: deck.id,
    body: checked.body,
    known,
    now: now(),
  })
  if (saved.result === 'conflict')
    throw new HTTPException(409, {
      res: reply(c, 409, { error: 'conflict' }),
    })
  c.header('Cache-Control', 'private, no-store')
  return { revision: saved.revision, pending: saved.pending, savedAt: now() }
})
