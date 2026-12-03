/** @jsxImportSource hono/jsx */
import type { JSXNode } from 'hono/jsx'
import type { HtmlEscapedString } from 'hono/utils/html'
import { BfScripts } from '@barefootjs/hono/scripts'
import { RequestContext } from 'hono/jsx-renderer'
import type { Context } from 'hono'
import { html } from 'hono/html'
import { href as stylesheet } from '../../dist/service-css.json'
import { siteFooter } from './footer'
import { serviceHeader } from './service-header'
import type { Lang } from './i18n'
import { langOf } from './lang'
import { SERVICE_NAME } from './service'
import type { PageWidth } from './shell'
import { PageScripts } from './page-scripts'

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
    pageClass?: string
    languageSwitchUrl?: URL
    fullNavigation?: boolean
  } = {},
) {
  context.set('serviceStylesheet', true)
  context.header('X-Service-Stylesheet', stylesheet)
  const lang = langOf(context)
  const url = options.languageSwitchUrl ?? new URL(context.req.url)
  const document = (
    <RequestContext.Provider value={context}>
      <html lang={lang}>
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title lang={options.titleLang}>
            {title} - {SERVICE_NAME}
          </title>
          <link rel="stylesheet" href={stylesheet} data-service-stylesheet="" />
          {await options.head}
          {options.fullNavigation ? (
            <script src="/share.js" defer></script>
          ) : (
            <PageScripts />
          )}
        </head>
        <body>
          {await serviceHeader(lang, options.account)}
          <main bf-region={options.fullNavigation ? undefined : 'page'}>
            <div
              class={['page', `page-${width}`, options.pageClass]
                .filter(Boolean)
                .join(' ')}
            >
              {await body}
            </div>
          </main>
          {await siteFooter(lang, url, !options.fullNavigation)}
          <BfScripts />
        </body>
      </html>
    </RequestContext.Provider>
  )
  return html`<!doctype html>${document}`
}
