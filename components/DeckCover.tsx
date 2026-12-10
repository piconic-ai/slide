export function DeckCover(props: { name: string; coverUrl: string | null }) {
  return (
    <span className="deck-cover">
      <span className="deck-cover-name" aria-hidden="true">
        {props.name}
      </span>
      {props.coverUrl && (
        <img
          data-cover=""
          src={props.coverUrl}
          alt=""
          loading="lazy"
          referrerpolicy="no-referrer"
        />
      )}
    </span>
  )
}
