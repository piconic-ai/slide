import { routeOf } from '@/zero/shared'
import type { Child } from '../types'
import { externalDocumentPath } from '../src/communities/external-document'
import { CoverLink } from './CoverLink'

export function ExternalDocumentCard(props: {
  talk: Readonly<{ id: number; title: string; presenter: string; url: string }>
  anchor?: string
  children?: Child
}) {
  return (
    <li className="deck-card">
      <CoverLink
        name={props.talk.title}
        href={externalDocumentPath(props.talk.url)}
        image={routeOf('GET /covers/external-talk/:id', {
          params: { id: String(props.talk.id) },
        })}
        holdName
        id={props.anchor}
      />
      {props.talk.presenter && (
        <p className="card-meta">{props.talk.presenter}</p>
      )}
      {props.children}
    </li>
  )
}
