import type { Child } from '../types'
import { CompactSlideCover } from './CompactSlideCover'
import { CoverLink } from './CoverLink'
import { pageShotPath } from '../src/covers/shot'
import { FACE_SHOWN } from '../src/profile/face-size'
import { FaceImage } from './FaceImage'

export function CompactDeckCard(props: {
  deck: Readonly<{
    name: string
    href: string
    coverUrl: string | null
    deploymentId: string | null
    avatarUrl: string
    authorHref: string
    handle: string
  }>
  translation?: Readonly<{ handle: string; slug: string }>
  children?: Child
}) {
  const deck = props.deck
  const deployment = props.deck.deploymentId
  const previewPages = deployment
    ? [1, 2, 3].map((page) => pageShotPath(deployment, page))
    : []
  const initial = props.deck.handle.charAt(0).toUpperCase()
  return (
    <li
      className="deck-card"
      data-translation-handle={props.translation?.handle}
      data-translation-slug={props.translation?.slug}
      data-translation-hold={props.translation ? '' : undefined}
    >
      {deck.coverUrl && deployment ? (
        <CompactSlideCover
          href={deck.href}
          name={deck.name}
          coverUrl={deck.coverUrl}
          previewPages={previewPages}
        />
      ) : (
        <CoverLink name={deck.name} href={deck.href} image={null} />
      )}
      <p className="card-meta">
        <a className="card-author" href={deck.authorHref}>
          <span className="card-author-face" aria-hidden="true">
            {initial}
            <FaceImage src={deck.avatarUrl} shown={FACE_SHOWN.card} />
          </span>
          @{deck.handle}
        </a>
        {props.children}
      </p>
    </li>
  )
}
