import { initialOf, letterTone, type LogoSize } from '../src/communities/logo'
import type { CommunityColor } from '../src/site/cover-pattern'

export function CommunityLogo(props: {
  name: string
  color: CommunityColor
  logoUrl: string | null
  size: LogoSize
}) {
  const base = `community-logo community-logo-${props.size}`
  if (props.logoUrl !== null) {
    return (
      <img
        className={base}
        src={props.logoUrl}
        alt=""
        width={props.size}
        height={props.size}
      />
    )
  }
  const className = `${base} tone-${props.color} tone-text-${letterTone(props.color)}`
  const letter = initialOf(props.name)
  return (
    <span className={className} aria-hidden="true">
      {letter}
    </span>
  )
}
