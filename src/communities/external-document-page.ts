import { xPostFrame } from '../share/x-post-page'
import { html } from 'hono/html'
import { pageShell } from '../site/shell'
import type { Lang } from '../site/i18n'
import { viewerStyle } from '../share/viewer-style'
import { linkCheckPrompt, linkCheckTrigger } from '../share/link-check'

type DocumentView = {
  title: string
  presenter: string
  source: string
  player: { kind: 'native' | 'external'; url: string } | null
  meetings: readonly { href: string; label: string }[]
  related: ReturnType<typeof html> | string
  posts: readonly string[]
}

const outbound = (href: string, label: string) =>
  html`<a
    class="related-link"
    href="${href}"
    target="_blank"
    rel="noopener noreferrer nofollow ugc"
    ${linkCheckTrigger()}
    >${label} ↗</a
  >`

export function externalDocumentPage(view: DocumentView, lang: Lang, url: URL) {
  const original = lang === 'ja' ? '配信元で開く' : 'Open original'
  return pageShell({
    url,
    lang,
    title: view.title,
    pageClass: 'viewer',
    style: html`${viewerStyle}
      <style>
        .source-fallback {
          min-height: clamp(180px, 38vw, 360px);
          display: grid;
          place-content: center;
          justify-items: center;
          gap: 16px;
          padding: 24px;
          text-align: center;
          background: var(--muted);
        }
        .source-fallback p {
          margin: 0;
          color: var(--muted-foreground);
        }
        .source-fallback .related-link {
          background: var(--primary);
          border-color: var(--primary);
          color: var(--primary-foreground);
        }
      </style>`,
    body: html`<div class="viewer-layout" data-side="true">
        <div class="stage">
          ${
            view.player
              ? html`<iframe
                  src="${view.player.url}"
                  title="${view.title}"
                  ${view.player.kind === 'external' && html`sandbox="allow-scripts allow-same-origin allow-presentation"`}
                  allow="fullscreen"
                  referrerpolicy="no-referrer"
                ></iframe>`
              : html`<div class="source-fallback">
                  <p>
                    ${lang === 'ja' ? 'この資料は配信元でご覧ください。' : 'View these slides on the original site.'}
                  </p>
                  ${outbound(view.source, original)}
                </div>`
          }
        </div>
        <div class="viewer-head">
          <div class="viewer-title"><h1>${view.title}</h1></div>
        </div>
        <aside class="viewer-side">
          ${view.presenter && html`<p class="viewer-author">${view.presenter}</p>`}
          <section class="related-links">
            <h2>${lang === 'ja' ? '関連リンク' : 'Related links'}</h2>
            <ul>
              ${view.meetings.map((link) => html`<li><a class="related-link" href="${link.href}">${link.label}</a></li>`)}
              ${view.posts.map((post) => html`<li>${xPostFrame(post, lang)}${outbound(post, lang === 'ja' ? '発表者の投稿' : 'Presenter’s post')}</li>`)}
              ${view.player && html`<li>${outbound(view.source, original)}</li>`}
            </ul>
          </section>
        </aside>
      </div>
      ${view.related} ${linkCheckPrompt(lang)}`,
  })
}
