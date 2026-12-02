import { html } from 'hono/html'
import { pageShell } from '../site/shell'
import type { Lang } from '../site/i18n'
import { viewerStyle } from '../share/viewer-style'
import { linkCheckPrompt, linkCheckTrigger } from '../share/link-check'

type DocumentView = {
  title: string
  presenter: string
  source: string
  player: string | null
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
    style: viewerStyle,
    body: html`<div class="viewer-layout" data-side="true">
        <div class="stage">
          ${
            view.player
              ? html`<iframe
                  src="${view.player}"
                  title="${view.title}"
                  sandbox="allow-scripts allow-same-origin allow-presentation"
                  allow="fullscreen"
                  referrerpolicy="no-referrer"
                ></iframe>`
              : outbound(view.source, original)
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
              ${view.posts.map((post) => html`<li>${outbound(post, lang === 'ja' ? '発表者の投稿' : 'Presenter’s post')}</li>`)}
              <li>${outbound(view.source, original)}</li>
            </ul>
          </section>
        </aside>
      </div>
      ${view.related} ${linkCheckPrompt(lang)}`,
  })
}
