/** @jsxImportSource hono/jsx */
import { AccountMenu } from '@/components/AccountMenu'
import { LanguageRow } from '@/components/LanguageRow'
import { SiteHeader } from '@/components/SiteHeader'
import { WordsSwitch } from '@/components/WordsSwitch'
import { WORDS_SWITCH } from '../share/words-switch'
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
    /** Whether anything on the page may be in the language of its reader (F50-AC302). */
    translates?: boolean
  }> = {},
) => (
  <SiteHeader
    lang={lang}
    url={url}
    account={options.account}
    upload={options.upload}
    routed={options.routed}
    words={
      options.translates && (
        <WordsSwitch
          __instanceId="WordsSwitch_header"
          label={WORDS_SWITCH[lang]}
        />
      )
    }
  >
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
