/** @jsxImportSource hono/jsx */
import { AccountMenu } from '@/components/AccountMenu'
import type { Lang } from './i18n'
import { siteHeader } from './header'

export const serviceHeader = (
  lang: Lang,
  account: 'shown' | 'none' = 'shown',
) =>
  siteHeader(
    lang,
    account,
    account === 'shown' ? (
      <AccountMenu __instanceId="AccountMenu_header" lang={lang} />
    ) : undefined,
  )
