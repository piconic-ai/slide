import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import { accountTitles, signInPrompt } from '../../decks/pages'
import { privatePage } from '../../site/private-page-routes'
import { langOf } from '../../site/lang'
import { listManagedCommunities } from '../../communities/admin-store'
import {
  communityManageBody,
  communityManageTitle,
} from '../../communities/manage-page'
import { COMMUNITY_MANAGE_PATH } from '../../communities/new-landing'

/**
 * The communities the signed-in person runs (F30-AC60, F30-AC61). Like the
 * list of their slides, someone not signed in is asked to sign in, coming
 * back here (F30-AC62), and a suspended person is refused by currentOwner.
 */
export default defineHandler(async (c) => {
  const owner = await currentOwner(c)
  const lang = langOf(c)
  if (!owner)
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang, COMMUNITY_MANAGE_PATH),
      401,
    )
  const managed = await listManagedCommunities(c.env.DB, owner.userId)
  return privatePage(
    c,
    communityManageTitle(lang),
    communityManageBody(managed, lang),
  )
})
