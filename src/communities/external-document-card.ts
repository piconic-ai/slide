import { html } from 'hono/html'
import { deckCover } from '../site/deck-card'
import { externalDocumentPath } from './external-document'

export function externalDocumentCard(
  talk: { id: number; title: string; url: string },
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
    ${actions}
  </li>`
}
