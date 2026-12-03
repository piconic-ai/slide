/** @jsxImportSource hono/jsx */
import { compactCoverLink } from './deck-card'
import { faceImage } from '../profile/face'
import { coverUrl } from '../share/cover'
import { profilePath, sharePath } from '../share/path'
import type { EventTalk } from '../links/link-page-store'
import { pageShotPath } from '../covers/shot'
import { CompactSlideCover } from '@/components/CompactSlideCover'
import type { HtmlEscapedString } from 'hono/utils/html'

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

export function compactDeckCard(
  deck: Readonly<{
    name: string
    href: string
    coverUrl: string | null
    deploymentId: string
    avatarUrl: string
    authorHref: string
    handle: string
  }>,
  position: string,
  action: Html | string = '',
) {
  return (
    <li class="deck-card">
      {deck.coverUrl ? (
        <CompactSlideCover
          __instanceId={`CompactSlideCover_${position}`}
          href={deck.href}
          name={deck.name}
          coverUrl={deck.coverUrl}
          previewPages={[1, 2, 3].map((page) =>
            pageShotPath(deck.deploymentId, page),
          )}
        />
      ) : (
        compactCoverLink(deck.name, deck.href, null)
      )}
      <p class="card-meta">
        <a class="card-author" href={deck.authorHref}>
          <span class="card-author-face" aria-hidden="true">
            {deck.handle.charAt(0).toUpperCase()}
            {faceImage(deck.avatarUrl)}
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
  href: sharePath(talk.handle, talk.slug),
  handle: talk.handle,
  avatarUrl: talk.avatarUrl,
  authorHref: profilePath(talk.handle),
  coverUrl: contentBase
    ? coverUrl(contentBase, talk.deploymentId, talk.coverPath)
    : null,
  deploymentId: talk.deploymentId,
})
