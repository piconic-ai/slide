import { initialOf, type LogoSize } from '../src/communities/logo'

/** A community's own picture, or the first letter of its name. */
export function CommunityLogo(props: {
  name: string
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
  return (
    <span className={className} aria-hidden="true">
      {initialOf(props.name)}
    </span>
  )
}
