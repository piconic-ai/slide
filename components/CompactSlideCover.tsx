'use client'

interface CompactSlideCoverProps {
  href: string
  name: string
  coverUrl: string | null
  previewPages?: readonly string[]
}

/** A cover that previews pages on hover and links to the viewer. */
export function CompactSlideCover(props: CompactSlideCoverProps) {
  return (
    <a
      className="card-cover compact-slide"
      href={props.href}
      aria-label={props.name}
      data-slide-preview={props.previewPages?.join(' ')}
    >
      <span className="deck-cover">
        <span className="deck-cover-name" aria-hidden="true">
          {props.name}
        </span>
        {props.coverUrl ? (
          <img
            data-cover
            src={props.coverUrl}
            alt=""
            loading="lazy"
            referrerpolicy="no-referrer"
          />
        ) : null}
        <img data-preview-image hidden alt="" />
      </span>
    </a>
  )
}
