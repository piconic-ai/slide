/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { compactCoverLink } from '../site/deck-card'
import { externalDocumentPath } from './external-document'

export function externalDocumentCard(
  talk: { id: number; title: string; presenter: string; url: string },
  actions: Child = '',
  anchor?: string,
) {
  return (
    <li class="deck-card">
      {compactCoverLink(
        talk.title,
        externalDocumentPath(talk.url),
        '/covers/external-talk/' + talk.id,
        anchor,
      )}
      {talk.presenter && <p class="card-meta">{talk.presenter}</p>}
      {actions}
    </li>
  )
}
