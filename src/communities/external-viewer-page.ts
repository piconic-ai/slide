import { html } from 'hono/html'
import { designTokensCssRaw } from '../site/design-tokens'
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
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join('; ')
}

const style = html`<style>
  ${designTokensCssRaw} * {
    box-sizing: border-box;
  }
  html,
  body {
    height: 100%;
    margin: 0;
  }
  body {
    display: flex;
    flex-direction: column;
    font: 14px/1.4 var(--font-sans);
    color: var(--foreground);
    background: var(--background);
  }
  .unavailable {
    display: grid;
    place-items: center;
    flex: 1;
    margin: 0;
    padding: 12px;
    text-align: center;
  }
  iframe {
    display: block;
    width: 100%;
    flex: 1 1 0;
    min-height: 0;
    border: 0;
    background: var(--stage);
  }
  footer,
  nav {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  footer {
    flex: none;
    flex-wrap: wrap;
    justify-content: space-between;
    padding: 2px 8px;
    border-top: 1px solid var(--border);
  }
  button,
  a {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 44px;
    min-height: 44px;
    padding: 0 8px;
    font: inherit;
    color: inherit;
  }
  button {
    border: 0;
    background: transparent;
    border-radius: 6px;
    cursor: pointer;
  }
  button:enabled:hover {
    background: var(--muted);
  }
  button:disabled {
    color: var(--muted-foreground);
    opacity: 0.5;
    cursor: default;
  }
  :focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -3px;
  }
  footer a {
    margin-inline-start: auto;
  }
  output {
    font-variant-numeric: tabular-nums;
  }
  [hidden] {
    display: none;
  }
</style>`

export function externalViewerPage(
  view: ExternalViewerSources & {
    title: string
    originalUrl: string
    sourceFormat?: 'reveal'
  },
  lang: Lang,
) {
  const t = text[lang]
  return html`<!doctype html>
    <html lang="${lang}">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${view.title}</title>
        ${style}
        ${view.sourceUrl && html`<script src="/external-viewer.js" defer></script>`}
      </head>
      <body>
        ${
          view.sourceUrl
            ? html`<iframe
                data-source-url="${view.sourceUrl}"
                data-source-format="${view.sourceFormat ?? ''}"
                title="${view.title}"
                src="${view.playerUrl ?? view.sourceUrl}"
                sandbox="allow-scripts allow-same-origin"
                referrerpolicy="no-referrer"
              ></iframe>`
            : html`<p class="unavailable">${t.unavailable}</p>`
        }
        <footer>
          ${
            view.sourceUrl &&
            view.playerUrl &&
            html`<button type="button" id="simple" hidden>
              ${t.fallback}
            </button>`
          }
          ${
            view.sourceUrl &&
            html`<nav id="pages" aria-label="${t.requested}" hidden>
              <button type="button" id="previous" aria-label="${t.previous}">
                ←
              </button>
              <span
                >${t.requested} <output aria-label="${t.requested}"></output
              ></span>
              <button type="button" id="next" aria-label="${t.next}">→</button>
            </nav>`
          }
          <a
            id="source"
            href="${view.originalUrl}"
            target="_blank"
            rel="noopener noreferrer nofollow ugc"
            >${t.source}</a
          >
        </footer>
      </body>
    </html>`
}
