/** @jsxImportSource hono/jsx */
import { FaceImage } from '@/components/FaceImage'
import { initialOf } from '../communities/logo'
import { FACE_SHOWN } from '../profile/face-size'
import type { Child } from 'hono/jsx'
import { messages, type Lang } from '../site/i18n'
import type { ShownEvent } from './viewer-event'

const text = messages({
  ja: { event: '発表したイベント' },
  en: { event: 'Presented at' },
})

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
 * Where they spoke, under their name (F24-AC57). While the event has no page of links,
 * it leads to its own site, which is asked about first (F27-AC53).
 */
export const viewerEvent = (event: ShownEvent | null, lang: Lang) =>
  event && (
    <a
      class="author-event"
      href={event.href}
      title={event.name}
      data-own-label={event.original}
      {...(event.to === 'site' && {
        rel: 'noopener nofollow ugc',
        'data-link-check': '',
        'aria-haspopup': 'dialog' as const,
      })}
    >
      <span class="visually-hidden">{text[lang].event} </span>
      <span data-own-words={event.original}>{event.name}</span>
    </a>
  )

/**
 * The author, on their disc: their picture, or their initial where they have
 * none, with the "+" to follow them, their name as a link to their profile, where
 * they spoke, and what is done with the slides they made. The author has the way to
 * the editing page in place of the "+".
 */
export const viewerAuthor = (
  view: ViewerAuthorView,
  parts: Readonly<{
    event?: Child
    follow?: Child
    edit?: Child
    actions?: Child
  }>,
) => (
  <div class="viewer-author">
    <a class="author-link" href={`/@${view.handle}`}>
      <span class="author-face" aria-hidden="true">
        {initialOf(view.name ?? view.handle)}
        {view.avatarUrl && (
          <FaceImage src={view.avatarUrl} shown={FACE_SHOWN.viewerAuthor} />
        )}
      </span>
      <span>{view.name ?? `@${view.handle}`}</span>
    </a>
    {parts.event}
    {parts.follow}
    {parts.edit}
    {parts.actions}
  </div>
)

/** Somebody whose slides are listed here, by the name they are listed with, if any. */
export const viewerPresenter = (name: string, event: Child) =>
  (name || event) && (
    <div class="viewer-author">
      {name && (
        <span class="author-link">
          <span class="author-face" aria-hidden="true">
            {initialOf(name)}
          </span>
          <span>{name}</span>
        </span>
      )}
      {event}
    </div>
  )
