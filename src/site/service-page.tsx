/** @jsxImportSource hono/jsx */
import { slidesFirstScript } from '../share/slides-first-page'
import type { JSXNode } from 'hono/jsx'
import type { HtmlEscapedString } from 'hono/utils/html'
import { BfScripts } from '@barefootjs/hono/scripts'
import { RequestContext } from 'hono/jsx-renderer'
import type { Context } from 'hono'
import { html } from 'hono/html'
import { href as stylesheet } from '../../dist/service-css.json'
import { SiteFooter } from '@/components/SiteFooter'
import { TranslatedImages } from '@/components/TranslatedImages'
import { openedSlideScript, wholeBeginning } from '../share/opened-slide-page'
import { serviceHeader } from './service-header'
import type { Lang } from './i18n'
import { knownAccountScript } from './known-account'
import { langOf } from './lang'
import type { SlideColours } from '../decks/slide-colours'
import { SERVICE_NAME } from './service'
import type { PageWidth } from './shell'
import { NameFaces } from './name-faces'
import { PageScripts } from './page-scripts'
import { SiteIcons } from './site-icons'

type PageContent = JSXNode | HtmlEscapedString | Promise<HtmlEscapedString>

export async function servicePage(
  context: Context,
  title: string,
  body: PageContent,
  width: PageWidth,
  options: {
    titleLang?: Lang
    head?: PageContent
    account?: 'shown' | 'none'
    /** Whether the header leads to /upload (F03-AC220). */
    upload?: 'shown' | 'none'
    pageClass?: string
    /** Of the slide the page is about, for its header as well. */
    colours?: SlideColours
    /** Whether a list may lead here by the cover of a slide (F53-AC4). */
    opened?: 'slide'
    /**
     * Whether the reader has the covers of its lists in their language (F50-AC295). A
     * page with lists says it either way.
     */
    translatedCovers?: boolean
    /** Whether the way back to its own words is on the page itself, and not in the header. */
    hasWordsSwitch?: boolean
    /** Whether its reader has notes on the slides, which are there or not from the start. */
    hasNotes?: boolean
    languageSwitchUrl?: URL
    fullNavigation?: boolean
  } = {},
) {
  context.header('X-Service-Stylesheet', stylesheet)
  const lang = langOf(context)
  const url = options.languageSwitchUrl ?? new URL(context.req.url)
  if (options.opened) context.header('Vary', 'Sec-Fetch-Site', { append: true })
  const isFromHere =
    options.opened !== undefined &&
    context.req.header('Sec-Fetch-Site') === 'same-origin'
  const opened = options.hasNotes || isFromHere
  const document = (
    <RequestContext.Provider value={context}>
      <html lang={lang}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          {/* Ahead of the stylesheet, which it would wait for. */}
          {options.opened && slidesFirstScript()}
          {isFromHere && wholeBeginning()}
          {opened && openedSlideScript(true)}
          {options.account !== 'none' && knownAccountScript()}
          <title lang={options.titleLang}>
            {title} - {SERVICE_NAME}
          </title>
          <SiteIcons />
          <NameFaces />
          <link rel="stylesheet" href={stylesheet} data-service-stylesheet="" />
          {await options.head}
          {options.fullNavigation ? (
            <script src="/share.js" defer></script>
          ) : (
            <PageScripts opened={opened} />
          )}
        </head>
        <body data-colours={options.colours}>
          {await serviceHeader(lang, url, {
            account: options.account,
            upload: options.upload,
            routed: !options.fullNavigation,
            translates:
              options.translatedCovers !== undefined && !options.hasWordsSwitch,
          })}
          <main bf-region={options.fullNavigation ? undefined : 'page'}>
            <div
              class={['page', `page-${width}`, options.pageClass]
                .filter(Boolean)
                .join(' ')}
            >
              {await body}
            </div>
            {options.translatedCovers && <TranslatedImages language={lang} />}
          </main>
          <SiteFooter lang={lang} />
          <BfScripts />
        </body>
      </html>
    </RequestContext.Provider>
  )
  return html`<!doctype html>${document}`
}
