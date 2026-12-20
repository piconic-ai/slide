import { routeOf } from '@/zero/shared'
import { privateAccessPage } from '../../../../site/private-page-routes'
import { defineHandler } from '@/zero/server'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../../../../auth/owner-middleware'
import { recordPublished } from '../../../../metrics/published-routes'
import { resolveDeck } from '../../../../decks/store'
import { readHandle } from '../../../../share/store'
import { applyAuthorCommand } from '../../../../publication/author'
import {
  deckPathSchema,
  externalFormDestination,
  externalFormResult,
  revisionSchema,
  now,
  formRequestSchema,
  authorRequestSchema,
  commandOf,
  AuthorRequest,
  alreadyPublic,
} from '../../../../publication/shared-routes'

export default defineHandler({ param: deckPathSchema })(
  csrf(),
  async (c, { param }) => {
    // A form posted after the owner session ended shows the sign-in page.
    const owner = await currentOwner(c)
    if (!owner) return privateAccessPage(c, 'sign-in')
    const deck = await resolveDeck(c.env.DB, owner.userId, param.deck)
    if (!deck) return c.text('Deck not found', 404)
    const { next, ...fields } = await c.req.parseBody()
    const back = (result: string) =>
      c.redirect(
        routeOf('GET /my/slides/:deck', {
          params: { deck: deck.slug },
          query: { result },
        }),
        303,
      )
    if (
      fields.action === 'publish_external' ||
      fields.action === 'pause_external'
    ) {
      const destination = await externalFormDestination(c.env.DB, {
        deck,
        owner: owner.userId,
        action: fields.action,
        expectedRevision: fields.expectedRevision,
        next,
      })
      return destination
        ? c.redirect(destination, 303)
        : c.text('Deck not found', 404)
    }
    const body = formRequestSchema.safeParse(fields)
    if (!body.success) return back('invalid')
    const result = await applyAuthorCommand(c.env.DB, {
      deckId: deck.id,
      ownerUserId: owner.userId,
      command: commandOf(body.data),
      expectedRevision: body.data.expectedRevision,
      now: now(),
    })
    if (result.kind === 'not_found') return c.text('Deck not found', 404)
    if (result.kind === 'applied' && body.data.action === 'publish')
      await recordPublished(c, {
        deckId: deck.id,
        deploymentId: body.data.deploymentId,
        at: now(),
      })
    // The viewer's notice publishes from there and returns there when it worked,
    // or when the version it asked for is already public (a second press);
    // any other refusal is explained on the deck page.
    const done =
      result.kind === 'applied' ||
      result.kind === 'unchanged' ||
      (result.kind === 'conflict' &&
        alreadyPublic(result.publication, body.data))
    const handle =
      next === 'viewer' && done
        ? await readHandle(c.env.DB, owner.userId)
        : null
    return handle
      ? c.redirect(`/@${handle}/${deck.slug}`, 303)
      : back(result.kind)
  },
)
