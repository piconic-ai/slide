'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import {
  connectRelationship,
  type Relationship,
  type RelationshipView,
} from '../src/share/viewer-relationship-client'
import { FOLLOWED_MARK, PLUS_MARK } from '../src/site/plus-mark'
import { routeOf } from '@/zero/shared'

/**
 * The "+" on the face of the author (F21-AC72), drawn as that of the top page
 * (components/FollowPlus.tsx). For a reader without scripts it leads to the page
 * that asks first; with them it is a button that is on or off. It turns with the
 * press, and goes to that page when the change was not saved. A muted author
 * cannot be followed, so it goes away while the menu says they are muted.
 */
export function ViewerFollow(props: {
  state: Relationship
  handle: string
  slide: string
  /** Its name, which stays the same while it is on or off. */
  label: string
}) {
  const initial: RelationshipView = {
    state: props.state,
    slide: props.slide,
    pending: null,
  }
  const [view, setView] = createSignal(initial)
  const saving = () => view().pending === 'follow'
  const following = () => (view().state === 'following') !== saving()
  let link: HTMLAnchorElement
  let session: ReturnType<typeof connectRelationship>
  onMount(() => {
    session = connectRelationship(link, initial, setView)
  })
  onCleanup(() => session?.dispose())
  const keyDown = (event: KeyboardEvent) => {
    // A link follows Enter alone, and a button the space bar too.
    if (event.key !== ' ') return
    event.preventDefault()
    link.click()
  }
  return (
    <span className="follow-face" hidden={view().state === 'muted'}>
      <a
        ref={(element: HTMLAnchorElement) => {
          link = element
        }}
        className="plus"
        role="button"
        data-slide-return=""
        data-viewer-relation="follow"
        aria-pressed={following() ? 'true' : 'false'}
        aria-label={props.label}
        aria-busy={saving() ? 'true' : undefined}
        title={props.label}
        href={routeOf('GET /follows/new', {
          query: { handle: props.handle, slide: view().slide },
        })}
        onClick={(event: MouseEvent) =>
          session?.activate(event, 'follow', props.handle)
        }
        onKeyDown={keyDown}
      >
        <svg viewBox="0 0 28 28" aria-hidden="true">
          <path d={following() ? FOLLOWED_MARK : PLUS_MARK} />
        </svg>
      </a>
    </span>
  )
}
