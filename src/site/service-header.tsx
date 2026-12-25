/** @jsxImportSource hono/jsx */
import { AccountMenu } from '@/components/AccountMenu'
import { SiteHeader } from '@/components/SiteHeader'
import type { Lang } from './i18n'

// Keep this a function: pure-test-layout would trace a component's source test
// into AccountMenu's global effects. Pass its ID by hand until instance IDs are removed.
export const serviceHeader = (
  lang: Lang,
  account: 'shown' | 'none' = 'shown',
  upload: 'shown' | 'none' = 'shown',
) => (
  <SiteHeader lang={lang} account={account} upload={upload}>
    {account === 'shown' ? (
      <AccountMenu __instanceId="AccountMenu_header" lang={lang} />
    ) : undefined}
  </SiteHeader>
)
