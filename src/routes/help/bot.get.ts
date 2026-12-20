import { defineHandler } from '@/zero/server'
import { HELP_BOT_PAGE_POLICY, helpBotPage } from '../../site/help-bot-page'
import { alternateLinks } from '../../site/i18n'

export const early = true

// The bot's page keeps its URL, which a User-Agent names (D-46); it is
// registered before the aims so that no aim path can hide it.
export default defineHandler(async (c) => {
  const url = new URL(c.req.url)
  return c.html(await helpBotPage(c), 200, {
    'Content-Security-Policy': HELP_BOT_PAGE_POLICY,
    Link: alternateLinks(c.env.PUBLIC_ORIGIN, url),
  })
})
