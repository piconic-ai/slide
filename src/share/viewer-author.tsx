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

/** Somebody whose slides are listed here, by the name they are listed with. */
export const viewerPresenter = (name: string) =>
  name && (
    <p class="viewer-author">
      <span class="author-link">
        <span class="author-face" aria-hidden="true">
          {[...name][0]}
        </span>
        <span>{name}</span>
      </span>
    </p>
  )
