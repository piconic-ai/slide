'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import {
  connectRelationship,
  type Relationship,
  type RelationshipView,
} from '../src/share/viewer-relationship-client'
import { routeOf } from '@/zero/shared'

interface ViewerMuteProps {
  state: Relationship
  handle: string
  slide: string
  label: string
  status: string
  release: string
  releaseName: string
  hint: string
}

/** Muting the author, in the menu of the viewer. It knows of the "+" beside it. */
export function ViewerMute(props: ViewerMuteProps) {
  const initial: RelationshipView = {
    state: props.state,
    slide: props.slide,
    pending: null,
  }
  const [view, setView] = createSignal(initial)
  const muted = () => view().state === 'muted'
  const confirmation = () =>
    routeOf('GET /mutes/new', {
      query: { handle: props.handle, slide: view().slide },
    })
  let link: HTMLAnchorElement
  let session: ReturnType<typeof connectRelationship>
  onMount(() => {
    session = connectRelationship(link, initial, setView)
  })
  onCleanup(() => session?.dispose())
  return (
    <span className="mute-item">
      <span data-mute-status="" hidden={!muted()}>
        {props.status}
      </span>
      <a
        ref={(element: HTMLAnchorElement) => {
          link = element
        }}
        data-slide-return=""
        data-viewer-relation="mute"
        data-muted={String(muted())}
        data-mute-href={confirmation()}
        href={
          muted() ? routeOf('GET /settings/blocks') + '#mutes' : confirmation()
        }
        aria-busy={view().pending === 'mute' ? 'true' : undefined}
        title={muted() ? props.releaseName : props.hint}
        aria-label={muted() ? props.releaseName : props.label}
        onClick={(event: MouseEvent) =>
          session?.activate(event, 'mute', props.handle)
        }
      >
        {muted() ? props.release : props.label}
      </a>
    </span>
  )
}
