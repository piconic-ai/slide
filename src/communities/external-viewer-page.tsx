/** @jsxImportSource hono/jsx */
import { html } from 'hono/html'
import type { Context } from 'hono'
import { RequestContext } from 'hono/jsx-renderer'
import { BfScripts } from '@barefootjs/hono/scripts'
import { ExternalPlayerControls } from '@/components/ExternalPlayerControls'
import { externalPageNumber } from './external-page-number'
import { href as stylesheet } from '../../dist/external-viewer-css.json'
import { messages, type Lang } from '../site/i18n'

type ExternalViewerSources = Readonly<{
  sourceUrl: string | null
  playerUrl: string | null
}>

const text = messages({
  ja: {
    source: '配布元を開く',
    fallback: '簡易表示に切り替える',
    previous: '前のページ',
    next: '次のページ',
    requested: '指定ページ',
    unavailable: 'この資料は配布元でご覧ください。',
  },
  en: {
    source: 'Open original',
    fallback: 'Use simple viewer',
    previous: 'Previous page',
    next: 'Next page',
    requested: 'Requested page',
    unavailable: 'View these slides on the original site.',
  },
})

/** Both addresses have been checked against the service origin by the route. */
export const externalViewerPolicy = (sources: ExternalViewerSources) => {
  const origins = new Set<string>()
  if (sources.sourceUrl) {
    origins.add(new URL(sources.sourceUrl).origin)
    if (sources.playerUrl) origins.add(new URL(sources.playerUrl).origin)
  }
  return [
    "default-src 'none'",
    'frame-src ' + (origins.size ? [...origins].join(' ') : "'none'"),
    sources.sourceUrl ? "script-src 'self'" : "script-src 'none'",
    "style-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ')
}

export function externalViewerPage(
  context: Context,
  view: ExternalViewerSources & {
    title: string
    originalUrl: string
    sourceFormat?: 'reveal'
  },
  lang: Lang,
) {
  const t = text[lang]
  return html`<!doctype html>${(
      <RequestContext.Provider value={context}>
        <html lang={lang}>
          <head>
            <meta charset="utf-8" />
            <meta
              name="viewport"
              content="width=device-width, initial-scale=1"
            />
            <title>{view.title}</title>
            <link rel="stylesheet" href={stylesheet} />
          </head>
          <body>
            {view.sourceUrl ? (
              <>
                <iframe
                  title={view.title}
                  src={view.playerUrl ?? view.sourceUrl}
                  sandbox="allow-scripts allow-same-origin"
                  referrerpolicy="no-referrer"
                />
                <ExternalPlayerControls
                  originalUrl={view.originalUrl}
                  sourceUrl={view.sourceUrl}
                  playerUrl={view.playerUrl}
                  number={externalPageNumber(view.sourceUrl, view.sourceFormat)}
                  openLabel={t.source}
                  fallbackLabel={t.fallback}
                  previousLabel={t.previous}
                  nextLabel={t.next}
                  requestedLabel={t.requested}
                />
              </>
            ) : (
              <>
                <p class="unavailable">{t.unavailable}</p>
                <footer>
                  <a
                    id="source"
                    href={view.originalUrl}
                    target="_blank"
                    rel="noopener noreferrer nofollow ugc"
                  >
                    {t.source}
                  </a>
                </footer>
              </>
            )}
            {view.sourceUrl && <BfScripts />}
          </body>
        </html>
      </RequestContext.Provider>
    )}`
}
