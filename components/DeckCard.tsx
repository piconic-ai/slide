import type { Child } from '../types'
import { DeckCover } from './DeckCover'

export function DeckCard(props: {
  deck: Readonly<{ name: string; href: string; coverUrl: string | null }>
  translation?: Readonly<{
    handle: string
    slug: string
    hold?: boolean
  }> | null
  children?: Child
}) {
  const deck = props.deck
  return (
    <li
      className="deck-card"
      data-translation-handle={props.translation?.handle}
      data-translation-slug={props.translation?.slug}
      data-translation-hold={
        props.translation && props.translation.hold !== false ? '' : undefined
      }
    >
      <a className="card-title" href={deck.href}>
        <DeckCover name={deck.name} coverUrl={deck.coverUrl} />
        <span className="deck-name">{deck.name}</span>
      </a>
      {props.children && <p className="card-meta">{props.children}</p>}
    </li>
  )
}
