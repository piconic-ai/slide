import type { LinkKind } from '../src/links/link'

export function LinkIcon(props: { kind: LinkKind }) {
  return (
    <svg
      className="link-icon"
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {props.kind === 'video' ? (
        <>
          <rect x="2.5" y="4" width="15" height="12" rx="3" />
          <path d="M8.5 7.5v5l4-2.5z" />
        </>
      ) : props.kind === 'article' ? (
        <>
          <path d="M5 2.5h6.5L15 6v11.5H5z" />
          <path d="M11 2.5V6.5h4" />
          <path d="M7.5 10h5M7.5 13h5" />
        </>
      ) : props.kind === 'event' ? (
        <>
          <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
          <path d="M3 8.5h14M7 2.5v4M13 2.5v4" />
        </>
      ) : (
        <path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.8-.8" />
      )}
    </svg>
  )
}
