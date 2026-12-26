/** @jsxImportSource hono/jsx */
import { FaceImage } from '@/components/FaceImage'
import { FACE_SHOWN } from '../profile/face-size'
import type { Child } from 'hono/jsx'

/** Who made the slides, as the viewer shows them on their disc. */
export type ViewerAuthorView = Readonly<{
  handle: string
  /** The name they chose; before they chose one, the handle stands in. */
  name: string | null
  avatarUrl: string | null
}>

/**
 * The author: their picture, or their initial where they have none, their name
 * as a link to their profile, and what a reader does with them, which is to
 * follow, or what they do with the slides themselves, which is to edit.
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
