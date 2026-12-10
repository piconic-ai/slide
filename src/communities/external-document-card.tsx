/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { CoverLink } from '@/components/CoverLink'
import { externalDocumentPath } from './external-document'

export function externalDocumentCard(
  talk: { id: number; title: string; presenter: string; url: string },
  actions: Child = '',
  anchor?: string,
) {
  return (
    <li class="deck-card">
      <CoverLink
        name={talk.title}
        href={externalDocumentPath(talk.url)}
        image={'/covers/external-talk/' + talk.id}
        id={anchor}
      />
      {talk.presenter && <p class="card-meta">{talk.presenter}</p>}
      {actions}
    </li>
  )
}
