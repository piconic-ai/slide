import type { Context } from 'hono'
import { helpBotBody, helpBotTitle } from './help-bot-body'
import { langOf } from './lang'
import { servicePage } from './service-page'
import { SERVICE_PAGE_POLICY } from './shell'

export const HELP_BOT_PAGE_POLICY = SERVICE_PAGE_POLICY

export const helpBotPage = (c: Context) => {
  const lang = langOf(c)
  return servicePage(c, helpBotTitle(lang), helpBotBody(lang), 'wide')
}
