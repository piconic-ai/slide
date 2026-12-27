import { noteFollow, noteWrite } from '../site/kept-page-client'
import { routeOf } from '@/zero/shared'
export type Relationship = 'can-follow' | 'following' | 'muted'
export type RelationshipAction = 'follow' | 'mute'
export type RelationshipView = {
  state: Relationship
  slide: string
  pending: RelationshipAction | null
  /** Whether the author follows the reader, once a release of a mute has told. */
  followsYou?: boolean
}

/** The path a request to follow, mute, or release goes to. */
function changePath(
  action: RelationshipAction,
  wanted: boolean,
  handle: string,
) {
  if (action === 'mute')
    return wanted
      ? routeOf('POST /mutes')
      : routeOf('POST /mutes/:handle/release', { params: { handle } })
  return wanted
    ? routeOf('POST /follows')
    : routeOf('POST /follows/:handle/release', { params: { handle } })
}

const sessions = new WeakMap<HTMLElement, ReturnType<typeof session>>()

/**
 * What the answer says is stored now, or null when it is not what was asked for.
 * That the author follows the reader is only told once they are not muted.
 */
function storedChange(
  action: RelationshipAction,
  wanted: boolean,
  data: unknown,
): Pick<RelationshipView, 'state' | 'followsYou'> | null {
  if (!data || typeof data !== 'object') return null
  if (action === 'follow') {
    if (!('following' in data) || data.following !== wanted) return null
    return { state: wanted ? 'following' : 'can-follow' }
  }
  if (
    !('muted' in data) ||
    data.muted !== wanted ||
    !('following' in data) ||
    typeof data.following !== 'boolean'
  )
    return null
  if (wanted) return data.following ? null : { state: 'muted' }
  return {
    state: data.following ? 'following' : 'can-follow',
    followsYou: 'followsYou' in data && data.followsYou === true,
  }
}

function session(viewer: HTMLElement, initial: RelationshipView) {
  let view = { ...initial, slide: viewer.dataset.currentSlide ?? initial.slide }
  const listeners = new Set<(value: RelationshipView) => void>()
  const events = new AbortController()
  let active: AbortController | null = null
  function update(value: Partial<RelationshipView>) {
    view = { ...view, ...value }
    for (const notify of listeners) notify(view)
  }
  function cancel() {
    active?.abort()
    active = null
    update({ pending: null })
  }
  viewer.addEventListener(
    'viewer-page-changed',
    () => {
      if (viewer.dataset.currentSlide)
        update({ slide: viewer.dataset.currentSlide })
    },
    { signal: events.signal },
  )
  window.addEventListener('pagehide', cancel, { signal: events.signal })

  async function change(
    action: RelationshipAction,
    link: HTMLAnchorElement,
    handle: string,
  ) {
    if (active || !viewer.contains(link)) return
    const request = new AbortController()
    active = request
    const wanted = view.state !== (action === 'follow' ? 'following' : 'muted')
    const path = changePath(action, wanted, handle)
    const form = new URL(link.dataset.muteHref ?? link.href, location.href)
      .searchParams
    update({ pending: action, slide: form.get('slide') ?? view.slide })
    link.focus()
    // Also where the page is left before the answer.
    if (action === 'mute') noteWrite(window)
    else noteFollow(window)
    let stored: ReturnType<typeof storedChange> = null
    try {
      // Only a non-redirected 200 may confirm a change. See frontend-migration.md.
      const response = await window.fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'manual',
        headers: { Accept: 'application/json' },
        body: form,
        signal: request.signal,
      })
      if (response.status === 200)
        stored = storedChange(action, wanted, await response.json())
    } catch {}
    if (active !== request) return
    if (!viewer.isConnected || !viewer.contains(link)) {
      active = null
      update({ pending: null })
      return
    }
    if (stored === null) {
      location.assign(link.href)
      return
    }
    active = null
    update({ ...stored, pending: null })
    if (action === 'mute')
      viewer.dispatchEvent(new Event('viewer-lists-changed'))
  }
  return {
    change,
    subscribe(notify: (value: RelationshipView) => void) {
      listeners.add(notify)
      notify(view)
      return () => {
        listeners.delete(notify)
        if (listeners.size) return
        events.abort()
        cancel()
        sessions.delete(viewer)
      }
    },
  }
}

export function connectRelationship(
  link: HTMLAnchorElement,
  initial: RelationshipView,
  notify: (value: RelationshipView) => void,
) {
  const viewer = link.closest<HTMLElement>('.viewer')
  if (!viewer) return
  const current = sessions.get(viewer) ?? session(viewer, initial)
  sessions.set(viewer, current)
  return {
    activate(event: MouseEvent, kind: RelationshipAction, handle: string) {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      event.preventDefault()
      return current.change(kind, link, handle)
    },
    dispose: current.subscribe(notify),
  }
}
