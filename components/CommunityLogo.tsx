import { initialOf, type LogoSize } from '../src/communities/logo'
import type { ShownWords } from '../src/translations/shown-words'

/** A community's own picture, or the first letter of its name. */
export function CommunityLogo(props: {
  name: ShownWords
  logoUrl: string | null
  size: LogoSize
}) {
  const className = `community-logo community-logo-${props.size}`
  if (props.logoUrl !== null) {
    return (
      <img
        className={className}
        src={props.logoUrl}
        alt=""
        width={props.size}
        height={props.size}
      />
    )
  }
  const name = props.name
  return (
    <span
      className={className}
      aria-hidden="true"
      data-own-words={name.original && initialOf(name.original)}
    >
      {initialOf(name.text)}
    </span>
  )
}
