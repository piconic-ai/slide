import { coverUrl } from '../share/cover'
import { listedSlidePath } from '../share/listed-source'
import { profilePath } from '../share/path'
import type { EventTalk } from '../links/link-page-store'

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
