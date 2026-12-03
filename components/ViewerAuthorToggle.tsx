'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import {
  connectRelationship,
  type Relationship,
  type RelationshipAction,
  type RelationshipView,
} from '../src/share/viewer-relationship-client'

interface ViewerAuthorToggleProps {
  kind: RelationshipAction
  state: Relationship
  handle: string
  slide: string
  label: string
  status: string
  release: string
  releaseName: string
  hint: string
}

export function ViewerAuthorToggle(props: ViewerAuthorToggleProps) {
  const initial: RelationshipView = {
    state: props.state,
    slide: props.slide,
    pending: null,
  }
  const [view, setView] = createSignal(initial)
  const isMute = props.kind === 'mute'
  const muted = () => view().state === 'muted'
  const active = () => (isMute ? muted() : view().state === 'following')
  const confirmation = () =>
    (isMute ? '/mutes/new?' : '/follows/new?') +
    new URLSearchParams({ handle: props.handle, slide: view().slide })
  let link: HTMLAnchorElement
  let session: ReturnType<typeof connectRelationship>
  onMount(() => {
    session = connectRelationship(link, initial, setView)
  })
  onCleanup(() => session?.dispose())
  function activate(event: MouseEvent) {
    if (
      !session ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    void session.change(props.kind, link, props.handle)
  }
  return (
    <span
      className={isMute ? 'mute-item' : 'viewer-follow-control'}
      hidden={!isMute && muted()}
    >
      {isMute && (
        <span data-mute-status="" hidden={!muted()}>
          {props.status}
        </span>
      )}
      <a
        ref={(element: HTMLAnchorElement) => {
          link = element
        }}
        data-slide-return=""
        data-viewer-relation={props.kind}
        data-muted={isMute ? String(muted()) : undefined}
        data-following={isMute ? undefined : String(active())}
        data-mute-href={isMute ? confirmation() : undefined}
        hidden={!isMute && muted()}
        href={isMute && muted() ? '/settings#mutes' : confirmation()}
        aria-busy={view().pending === props.kind ? 'true' : undefined}
        title={active() ? props.releaseName : props.hint}
        aria-label={active() ? props.releaseName : props.label}
        onClick={activate}
      >
        {active() ? (isMute ? props.release : props.status) : props.label}
      </a>
    </span>
  )
}
