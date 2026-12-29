/** @jsxImportSource hono/jsx */
import { AccountMenu } from '@/components/AccountMenu'
import { LanguageRow } from '@/components/LanguageRow'
import { SiteHeader } from '@/components/SiteHeader'
import type { Lang } from './i18n'

// Keep this a function: pure-test-layout would trace a component's source test
// into AccountMenu's global effects. Pass its ID by hand until instance IDs are removed.
export const serviceHeader = (
  lang: Lang,
  url: URL,
  options: Readonly<{
    account?: 'shown' | 'none'
    upload?: 'shown' | 'none'
    routed?: boolean
  }> = {},
) => (
  <SiteHeader lang={lang} url={url} {...options}>
    {options.account === 'none' ? undefined : (
      <AccountMenu
        __instanceId="AccountMenu_header"
        lang={lang}
        path={url.pathname}
      >
        <LanguageRow lang={lang} url={url} routed={options.routed} />
      </AccountMenu>
    )}
  </SiteHeader>
)
