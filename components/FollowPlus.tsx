'use client'

import {
  createMutation,
  createSignal,
  http,
  onCleanup,
  onMount,
} from '@barefootjs/client'
import {
  followRequest,
  type FollowKind,
  type FollowRequest,
} from '../src/site/home-follow'
import { homeText } from '../src/site/home-text'
import { noteFollow } from '../src/site/kept-page-client'
import type { Lang } from '../src/site/i18n'
import { FOLLOWED_MARK, PLUS_MARK } from '../src/site/plus-mark'
import { Toggle } from './ui/toggle'

/**
 * Follows a person or a community where they are named, and unfollows them on
 * another press (F44-AC46, F44-AC21). It turns with the press, takes no other
 * one until the answer, and goes back when that was not saved. Someone who is
 * not signed in gets the way to sign in instead (components/FollowOffer.tsx).
 */
export function FollowPlus(props: {
  lang: Lang
  kind: FollowKind
  handle: string
  /** As a button's label names them. */
  name: string
  /** What they are called themselves, where that is another name (F50-AC312). */
  ownName?: string
  following: boolean
  /** Whether they follow the reader, which makes it a "follow back" (F44-AC32). */
  followsYou: boolean
}) {
  const t = homeText[props.lang]
  // It stays the same while the button is on or off, which is told apart from it.
  const label =
    props.followsYou && !props.following
      ? t.followBackOf(props.name)
      : t.followOf(props.name)
  const [following, setFollowing] = createSignal(props.following)
  const [saving, setSaving] = createSignal(false)
  let left = false
  let gone = false
  let request: FollowRequest
  const [, send] = createMutation(() =>
    http.post<{ following: unknown }>(
      request.path,
      new URLSearchParams(request.fields),
      { headers: { Accept: 'application/json' } },
    ),
  )
  /** Whether they are followed now, or null when it may not have been saved. */
  const save = async () => {
    try {
      const said = await send()
      return typeof said?.following === 'boolean' ? said.following : null
    } catch {
      return null
    }
  }
  const leave = () => {
    left = saving()
  }
  // A page that was put away cannot know what became of its request.
  const restore = (event: PageTransitionEvent) => {
    if (event.persisted && left) window.location.reload()
  }
  onMount(() => {
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
  })
  onCleanup(() => {
    gone = true
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('pageshow', restore)
  })
  const press = async () => {
    if (saving()) return
    noteFollow(window)
    const before = following()
    request = followRequest(props.kind, props.handle, before)
    setSaving(true)
    setFollowing(!before)
    const answer = await save()
    if (gone) return
    setFollowing(answer ?? before)
    setSaving(false)
  }
  return (
    <Toggle
      type="button"
      className="plus"
      pressed={following()}
      aria-label={label}
      data-own-label={props.ownName && t.followOf(props.ownName)}
      aria-busy={saving() ? 'true' : undefined}
      onClick={press}
    >
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <path d={following() ? FOLLOWED_MARK : PLUS_MARK} />
      </svg>
    </Toggle>
  )
}
