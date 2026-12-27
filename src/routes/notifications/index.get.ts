import { privatePage } from '../../site/private-page-routes'
import { defineHandler } from '@/zero/server'
import { currentOwner } from '../../auth/owner-middleware'
import { accountTitles, signInPrompt } from '../../decks/pages'
import { langOf } from '../../site/lang'
import {
  notificationsBody,
  notificationsTitle,
} from '../../notifications/pages'
import { openNotifications } from '../../notifications/store'

export default defineHandler(async (c) => {
  const owner = await currentOwner(c)
  const lang = langOf(c)
  if (!owner)
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang),
      401,
    )
  const now = Date.now()
  const items = await openNotifications(
    c.env.DB,
    owner.userId,
    50,
    Math.floor(now / 1000),
  )
  return privatePage(
    c,
    notificationsTitle(lang),
    notificationsBody(items, lang, now),
  )
})
