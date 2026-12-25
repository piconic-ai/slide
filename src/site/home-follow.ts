/**
 * What a "+" of the top page sends (F44-AC21): the service's own forms, asked
 * for JSON, as /share.js does for the follow button of a profile. This file
 * reaches the browser, so it holds no parser.
 */

import { routeOf } from '@/zero/shared'

/**
 * Where a visitor who presses one is led: the sign-in, which returns to the top
 * page (src/auth/landing.ts).
 */
export const HOME_SIGN_IN_PATH = routeOf('GET /login', { query: { to: 'top' } })

/** What a button follows. */
export type FollowKind = 'person' | 'community'

/** A request for the forms that follow and unfollow. */
export type FollowRequest = Readonly<{
  path: string
  /** The form fields, sent as `application/x-www-form-urlencoded`. */
  fields: Readonly<Record<string, string>>
}>

/**
 * The request that follows (`release` false) or unfollows (`release` true)
 * the person or community `handle` names. The forms' own names: a person's
 * are in src/routes/follows/, a community's in
 * src/communities/follow-frames.ts.
 */
export const followRequest = (
  kind: FollowKind,
  handle: string,
  release: boolean,
): FollowRequest => {
  if (kind === 'person')
    return {
      path: release
        ? routeOf('POST /follows/:handle/release', { params: { handle } })
        : routeOf('POST /follows'),
      fields: { handle, slide: routeOf('GET /') },
    }
  return {
    path: release
      ? routeOf('POST /communities/follows/release')
      : routeOf('POST /communities/follows'),
    fields: { handle, back: routeOf('GET /') },
  }
}

/** The sign-in prompt a visitor who is not signed in gets (F44-AC22). */
export const followPromptKind = (kind: FollowKind) =>
  kind === 'person' ? 'follow' : 'follow-community'
