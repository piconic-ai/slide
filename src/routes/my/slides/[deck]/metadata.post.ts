import { routeOf } from '@/zero/shared'
import {
  revertDeckMetadata,
  saveDeckMetadata,
} from '../../../../decks/metadata-store'
import {
  parseMetadataForm,
  type MetadataNotice,
} from '../../../../decks/metadata-form'
import { csrf } from 'hono/csrf'
import { defineHandler } from '@/zero/server'
import { requireOwner } from '../../../../auth/owner-middleware'
import { resolveDeck } from '../../../../decks/store'
import { deckPathSchema } from '../../../../decks/shared-routes'

/**
 * Saves the title and description the author changed. Every outcome goes
 * back to the slide's page, which says what came of it.
 */
export default defineHandler({ param: deckPathSchema })(
  csrf(),
  requireOwner,
  async (c, { param }) => {
    const owner = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, owner, param.deck)
    if (!deck) return c.notFound()
    const back = (notice: MetadataNotice) =>
      c.redirect(
        routeOf('GET /my/slides/:deck', {
          params: { deck: deck.slug },
          query: { metadata: notice },
        }),
        303,
      )
    const form = parseMetadataForm(await c.req.parseBody())
    if (form.kind === 'revert') {
      if (!(await revertDeckMetadata(c.env.DB, deck.id, owner, form.field)))
        return c.notFound()
      return back('reverted')
    }
    if (form.kind !== 'changes') return back(form.kind)
    if (!(await saveDeckMetadata(c.env.DB, deck.id, owner, form.changes)))
      return c.notFound()
    return back('saved')
  },
)
