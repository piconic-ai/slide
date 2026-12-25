'use client'

import {
  createMutation,
  createSignal,
  http,
  onCleanup,
  onMount,
} from '@barefootjs/client'
import { followRequest, type FollowKind } from '../src/site/home-follow'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import { FOLLOWED_MARK, PLUS_MARK } from '../src/site/plus-mark'
import { Toggle } from './ui/toggle'

/**
 * Follows a person or a community where they are named, and unfollows them on
 * another press (F44-AC46, F44-AC21). Someone who is not signed in gets the way
 * to sign in instead (components/FollowOffer.tsx).
 */
export function FollowPlus(props: {
  lang: Lang
  kind: FollowKind
  handle: string
  /** As a button's label names them. */
  name: string
  following: boolean
  /** Whether they follow the reader, which makes it a "follow back" (F44-AC32). */
  followsYou: boolean
}) {
  const t = homeText[props.lang]
  const [following, setFollowing] = createSignal(props.following)
  const [pending, setPending] = createSignal(false)
  let left = false
  let gone = false
  const [, write] = createMutation(() => {
    const { path, fields } = followRequest(
      props.kind,
      props.handle,
      following(),
    )
    return http.post<{ following: boolean }>(
      path,
      new URLSearchParams(fields),
      {
        headers: { Accept: 'application/json' },
      },
    )
  })
  const leave = () => {
    left = pending()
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
    if (pending()) return
    setPending(true)
    try {
      const result = await write()
      if (!gone && typeof result?.following === 'boolean')
        setFollowing(result.following)
    } catch {
      // It stays as it was, for another try.
    } finally {
      if (!gone) setPending(false)
    }
  }
  return (
    <Toggle
      type="button"
      className="plus"
      pressed={following()}
      aria-label={
        following()
          ? t.unfollowOf(props.name)
          : props.followsYou
            ? t.followBackOf(props.name)
            : t.followOf(props.name)
      }
      disabled={pending()}
      onClick={press}
    >
      <svg viewBox="0 0 28 28" aria-hidden="true">
        <path d={following() ? FOLLOWED_MARK : PLUS_MARK} />
      </svg>
    </Toggle>
  )
}
