/** @jsxImportSource hono/jsx */
import { CoverLink } from '@/components/CoverLink'
import { faceImage } from '../profile/face'
import { FACE_SHOWN } from '../profile/face-size'
import { coverUrl } from '../share/cover'
import { listedSlidePath } from '../share/listed-source'
import { profilePath } from '../share/path'
import type { EventTalk } from '../links/link-page-store'
import { pageShotPath } from '../covers/shot'
import { CompactSlideCover } from '@/components/CompactSlideCover'
import type { Child } from 'hono/jsx'

export function compactDeckCard(
  deck: Readonly<{
    name: string
    href: string
    coverUrl: string | null
    deploymentId: string | null
    avatarUrl: string
    authorHref: string
    handle: string
  }>,
  position: string,
  action: Child = '',
) {
  const deployment = deck.deploymentId
  return (
    <li class="deck-card">
      {deck.coverUrl && deployment ? (
        <CompactSlideCover
          __instanceId={`CompactSlideCover_${position}`}
          href={deck.href}
          name={deck.name}
          coverUrl={deck.coverUrl}
          previewPages={[1, 2, 3].map((page) => pageShotPath(deployment, page))}
        />
      ) : (
        <CoverLink name={deck.name} href={deck.href} image={null} />
      )}
      <p class="card-meta">
        <a class="card-author" href={deck.authorHref}>
          <span class="card-author-face" aria-hidden="true">
            {deck.handle.charAt(0).toUpperCase()}
            {faceImage(deck.avatarUrl, { shown: FACE_SHOWN.card })}
          </span>
          @{deck.handle}
        </a>
        {action}
      </p>
    </li>
  )
}

export const compactDeckOf = (talk: EventTalk, contentBase: URL | null) => ({
  name: talk.title ?? talk.slug,
  href: listedSlidePath(talk),
  handle: talk.handle,
  avatarUrl: talk.avatarUrl,
  authorHref: profilePath(talk.handle),
  coverUrl:
    contentBase && talk.deploymentId
      ? coverUrl(contentBase, talk.deploymentId, talk.coverPath)
      : null,
  deploymentId: talk.deploymentId,
})
