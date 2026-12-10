import type { Child } from '../types'
import { DeckCover } from './DeckCover'

export function DeckCard(props: {
  deck: Readonly<{ name: string; href: string; coverUrl: string | null }>
  children?: Child
}) {
  const deck = props.deck
  return (
    <li className="deck-card">
      <a className="card-title" href={deck.href}>
        <DeckCover name={deck.name} coverUrl={deck.coverUrl} />
        <span className="deck-name">{deck.name}</span>
      </a>
      {props.children && <p className="card-meta">{props.children}</p>}
    </li>
  )
}
