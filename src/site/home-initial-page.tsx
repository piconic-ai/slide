/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { RequestContext } from 'hono/jsx-renderer'
import { HomeTabs } from '@/components/HomeTabs'
import { TranslatedImages } from '@/components/TranslatedImages'
import type { RecentDeck } from '../share/recent'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { Lang } from './i18n'
import { HOME_TABS_START, HOME_TABS_END } from './home-assets'

/** Keep the language-specific SSG shell and its compiled script manifest. */
export function withInitialSlides(
  shell: string,
  c: Context,
  lang: Lang,
  decks: readonly RecentDeck[],
  signedIn: boolean,
  translationCaps?: ReceiveCaps,
  translatedImages = false,
) {
  const first = shell.indexOf(HOME_TABS_START)
  const last = shell.indexOf(HOME_TABS_END, first + HOME_TABS_START.length)
  if (first < 0 || last < 0) throw new Error('Home asset has no timeline slot')
  const tabs = (
    <RequestContext.Provider value={c}>
      <HomeTabs
        lang={lang}
        initial={decks}
        signedIn={signedIn}
        translationCaps={translationCaps}
      />
      {translatedImages && (
        <TranslatedImages enabled={translatedImages} language={lang} />
      )}
    </RequestContext.Provider>
  )
  return (
    shell.slice(0, first) +
    String(tabs) +
    shell.slice(last + HOME_TABS_END.length)
  )
}
