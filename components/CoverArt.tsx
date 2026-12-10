import { coverShades, SHADES, type Cover } from '../src/site/cover-pattern'

export function CoverArt(props: { cover: Cover; label: string }) {
  const cover = props.cover
  const squares =
    cover.kind === 'pattern'
      ? coverShades(cover.seed).map(
          (shade) => `tone-${cover.color}${SHADES[shade] ?? ''}`,
        )
      : []
  if (cover.kind === 'image') {
    return (
      <img
        className="cover-image"
        src={cover.url}
        alt={props.label}
        referrerpolicy="no-referrer"
      />
    )
  }
  return (
    <div className="cover-pattern" role="img" aria-label={props.label}>
      {squares.map((className, index) => (
        <span key={index} className={className}></span>
      ))}
    </div>
  )
}
