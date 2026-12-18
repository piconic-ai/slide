/** @jsxImportSource hono/jsx */
import { type Context, Hono } from 'hono'
import { csrf } from 'hono/csrf'
import { z } from 'zod'
import { defineHandler } from '../app/handler-routes'
import { currentOwner } from '../auth/owner-middleware'
import { deckIdSchema } from '../decks/deck-id'
import { ownershipDisputePath } from '../external-slides/notice'
import { langOf } from '../site/lang'
import { privatePage } from '../site/private-page-routes'
import { claimStateOf, nextCheckAt } from './authorship-check'
import { checkAuthorship } from './authorship-check-api'
import {
  authorshipBody,
  authorshipSignInBody,
  authorshipTitle,
} from './authorship-page'
import { checkOutcomePath, parseCheckResult } from './authorship-paths'
import {
  issueAuthorshipCode,
  readAuthorshipClaim,
  readLastCheckedAt,
  requestOperatorCheck,
} from './authorship-store'

export const authorshipForms = new Hono<{ Bindings: Env }>()
const path = '/authorship/:deck'
const deckPathSchema = z.object({ deck: z.string() })
const now = () => Math.floor(Date.now() / 1000)

/** The deck and the signed-in claimant, or the answer that stops here. */
async function claimantOf(c: Context<{ Bindings: Env }>, deckId: string) {
  const deck = deckIdSchema.safeParse(deckId)
  if (!deck.success) return { stop: c.notFound() } as const
  const owner = await currentOwner(c)
  if (!owner) {
    const lang = langOf(c)
    return {
      stop: await privatePage(
        c,
        authorshipTitle(lang),
        authorshipSignInBody(ownershipDisputePath(deck.data), lang),
        401,
        'narrow',
      ),
    } as const
  }
  return {
    deck: deck.data,
    claimant: owner.userId,
    page: ownershipDisputePath(deck.data),
  } as const
}

// Opening the page records nothing (F47-AC51).
authorshipForms.get(
  path,
  defineHandler({ param: deckPathSchema })(async (c, { param }) => {
    const who = await claimantOf(c, param.deck)
    if ('stop' in who) return who.stop
    const [claim, lastCheckedAt] = await Promise.all([
      readAuthorshipClaim(c.env.DB, who.deck, who.claimant),
      readLastCheckedAt(c.env.DB, who.claimant),
    ])
    if (!claim) return c.notFound()
    const lang = langOf(c)
    const at = now()
    return privatePage(
      c,
      authorshipTitle(lang),
      authorshipBody(
        {
          path: who.page,
          source: claim.source,
          claim: claimStateOf(claim),
          result: parseCheckResult(
            c.req.query('result'),
            c.req.query('available'),
          ),
          waitSeconds: nextCheckAt(lastCheckedAt, at) - at,
        },
        lang,
      ),
      200,
      'narrow',
    )
  }),
)

authorshipForms.post(
  path + '/code',
  defineHandler({ param: deckPathSchema })(csrf(), async (c, { param }) => {
    const who = await claimantOf(c, param.deck)
    if ('stop' in who) return who.stop
    const claim = await issueAuthorshipCode(
      c.env.DB,
      who.deck,
      who.claimant,
      now(),
    )
    if (!claim) return c.notFound()
    return c.redirect(who.page, 303)
  }),
)

authorshipForms.post(
  path + '/check',
  defineHandler({ param: deckPathSchema })(csrf(), async (c, { param }) => {
    const who = await claimantOf(c, param.deck)
    if ('stop' in who) return who.stop
    const outcome = await checkAuthorship(c.env, who.deck, who.claimant)
    return c.redirect(checkOutcomePath(who.deck, outcome), 303)
  }),
)

authorshipForms.post(
  path + '/request',
  defineHandler({ param: deckPathSchema })(csrf(), async (c, { param }) => {
    const who = await claimantOf(c, param.deck)
    if ('stop' in who) return who.stop
    await requestOperatorCheck(c.env.DB, who.deck, who.claimant, now())
    return c.redirect(who.page, 303)
  }),
)
