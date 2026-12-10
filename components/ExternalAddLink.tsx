export function ExternalAddLink(props: {
  href: string
  label: string
  appearance: 'text' | 'button'
}) {
  return (
    <a
      className={
        props.appearance === 'text'
          ? 'community-add-external'
          : 'button-secondary'
      }
      href={props.href}
    >
      {props.label}
    </a>
  )
}
