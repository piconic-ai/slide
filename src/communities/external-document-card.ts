import { html } from 'hono/html'
import { deckCover } from '../site/deck-card'
import { externalDocumentPath } from './external-document'

export function externalDocumentCard(
  talk: { id: number; title: string; presenter: string; url: string },
  actions: ReturnType<typeof html> | string = '',
  anchor?: string,
) {
  return html`<li class="deck-card">
    <a
      ${anchor && html`id="${anchor}"`}
      class="card-cover compact-slide"
      href="${externalDocumentPath(talk.url)}"
      aria-label="${talk.title}"
    >
      ${deckCover(talk.title, '/covers/external-talk/' + talk.id)}
    </a>
    ${talk.presenter && html`<p class="card-meta">${talk.presenter}</p>`}
    ${actions}
  </li>`
}
