import { DeckCover } from './DeckCover'

// DeckCover owns the cover markup. CompactSlideCover keeps its own copy
// because a client component cannot import a server component (BF003).
export function CoverLink(props: {
  name: string
  href: string
  image: string | null
  holdName?: boolean
  id?: string
}) {
  return (
    <a
      id={props.id}
      className="card-cover compact-slide"
      href={props.href}
      aria-label={props.name}
    >
      <DeckCover
        name={props.name}
        coverUrl={props.image}
        holdName={props.holdName}
      />
    </a>
  )
}
