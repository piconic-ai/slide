import { defineHandler } from '@/zero/server'
import { langOf } from '../../../../site/lang'
import { privatePage } from '../../../../site/private-page-routes'
import { claimStateOf, nextCheckAt } from '../../../../reports/authorship-check'
import {
  authorshipBody,
  authorshipTitle,
} from '../../../../reports/authorship-page'
import { parseCheckResult } from '../../../../reports/authorship-paths'
import {
  readAuthorshipClaim,
  readLastCheckedAt,
} from '../../../../reports/authorship-store'
import {
  deckPathSchema,
  claimantOf,
  now,
} from '../../../../reports/authorship-shared-routes'

// Opening the page records nothing (F47-AC51).
export default defineHandler({ param: deckPathSchema })(async (
  c,
  { param },
) => {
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
        path: { deck: who.deck },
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
})
