export function DeckCover(props: {
  name: string
  coverUrl: string | null
  holdName?: boolean
}) {
  return (
    <span
      className="deck-cover"
      data-hold-name={props.holdName && props.coverUrl ? '' : undefined}
    >
      <span className="deck-cover-name" aria-hidden="true">
        {props.name}
      </span>
      {props.holdName && props.coverUrl && (
        <noscript>
          <span className="deck-cover-name" aria-hidden="true">
            {props.name}
          </span>
        </noscript>
      )}
      {props.coverUrl && (
        <img
          data-cover=""
          src={props.coverUrl}
          alt={props.holdName ? props.name : ''}
          aria-hidden={props.holdName ? 'true' : undefined}
          loading="lazy"
          referrerpolicy="no-referrer"
        />
      )}
    </span>
  )
}
