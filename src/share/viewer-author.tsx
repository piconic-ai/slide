/** @jsxImportSource hono/jsx */
import { FaceImage } from '@/components/FaceImage'
import { FACE_SHOWN } from '../profile/face-size'
import type { Child } from 'hono/jsx'

/** Who made the slides, as the viewer shows them under the title. */
export type ViewerAuthorView = Readonly<{
  handle: string
  /** The name they chose; before they chose one, the handle stands in. */
  name: string | null
  avatarUrl: string | null
}>

/**
 * The author's row: their picture, or their initial where they have none,
 * their name as a link to their profile, and the way to follow them.
 */
export const viewerAuthor = (view: ViewerAuthorView, control: Child) => (
  <p class="viewer-author">
    <a class="author-link" href={`/@${view.handle}`}>
      <span class="author-face" aria-hidden="true">
        {view.handle.slice(0, 1)}
        {view.avatarUrl && (
          <FaceImage src={view.avatarUrl} shown={FACE_SHOWN.viewerAuthor} />
        )}
      </span>
      <span>{view.name ?? `@${view.handle}`}</span>
    </a>
    {control}
  </p>
)
