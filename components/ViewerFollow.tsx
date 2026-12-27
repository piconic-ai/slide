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
  label: string
  /** What it is called while the author follows a reader who does not follow them. */
  backLabel: string
  followsYou: boolean
}) {
  const initial: RelationshipView = {
    state: props.state,
    slide: props.slide,
    pending: null,
  }
  const [view, setView] = createSignal<RelationshipView>(initial)
  const saving = () => view().pending === 'follow'
  const following = () => (view().state === 'following') !== saving()
  let link: HTMLAnchorElement
  let session: ReturnType<typeof connectRelationship>
  onMount(() => {
    session = connectRelationship(link, initial, setView)
  })
  onCleanup(() => session?.dispose())
  const label = () =>
    !following() && (view().followsYou ?? props.followsYou)
      ? props.backLabel
      : props.label
  // A link follows Enter alone. A button also takes the space bar, once it is let
  // go, and the page does not scroll by it.
  let held = false
  const spaceBar = (event: KeyboardEvent) => {
    if (event.key !== ' ') return
    event.preventDefault()
    const pressed = held && event.type === 'keyup'
    held = event.type === 'keydown'
    if (pressed) link.click()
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
        aria-label={label()}
        aria-busy={saving() ? 'true' : undefined}
        title={label()}
        href={routeOf('GET /follows/new', {
          query: { handle: props.handle, slide: view().slide },
        })}
        onClick={(event: MouseEvent) =>
          session?.activate(event, 'follow', props.handle)
        }
        onKeyDown={spaceBar}
        onKeyUp={spaceBar}
      >
        <svg viewBox="0 0 28 28" aria-hidden="true">
          <path d={following() ? FOLLOWED_MARK : PLUS_MARK} />
        </svg>
      </a>
    </span>
  )
}
