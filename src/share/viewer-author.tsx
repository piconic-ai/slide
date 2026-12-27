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

/** What the viewer shows of an author, whose profile may be missing. */
export const viewerAuthorOf = (
  handle: string,
  profile: Readonly<{ name: string | null; avatarUrl: string | null }> | null,
): ViewerAuthorView => ({
  handle,
  name: profile?.name ?? null,
  avatarUrl: profile?.avatarUrl ?? null,
})

/**
 * The author, on their disc: their picture, or their initial where they have
 * none, with the "+" to follow them, their name as a link to their profile, and
 * what is done with the slides they made. The author has the way to the editing
 * page in place of the "+".
 */
export const viewerAuthor = (
  view: ViewerAuthorView,
  parts: Readonly<{ follow?: Child; edit?: Child; actions?: Child }>,
) => (
  <div class="viewer-author">
    <a class="author-link" href={`/@${view.handle}`}>
      <span class="author-face" aria-hidden="true">
        {view.handle.slice(0, 1)}
        {view.avatarUrl && (
          <FaceImage src={view.avatarUrl} shown={FACE_SHOWN.viewerAuthor} />
        )}
      </span>
      <span>{view.name ?? `@${view.handle}`}</span>
    </a>
    {parts.follow}
    {parts.edit}
    {parts.actions}
  </div>
)

/** Somebody whose slides are listed here, by the name they are listed with. */
export const viewerPresenter = (name: string) =>
  name && (
    <div class="viewer-author">
      <span class="author-link">
        <span class="author-face" aria-hidden="true">
          {[...name][0]}
        </span>
        <span>{name}</span>
      </span>
    </div>
  )
