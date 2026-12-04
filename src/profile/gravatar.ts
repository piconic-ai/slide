import type { FaceSize } from './face-size'
import { PICTURE_SIDE, PICTURE_SMALL_SIDE } from './picture-policy'

/** How big a picture to ask Gravatar for, in pixels, as uploads are kept. */
export const GRAVATAR_SIDES: Readonly<Record<FaceSize, number>> = {
  large: PICTURE_SIDE,
  small: PICTURE_SMALL_SIDE,
}

const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

/**
 * The identifier Gravatar knows an address by: the address with the white
 * space at its ends taken off and every letter lower-cased, hashed with
 * SHA-256 and written in hexadecimal (docs.gravatar.com/rest/hash/).
 */
export async function gravatarHash(email: string): Promise<string> {
  const normalized = email.trim().toLowerCase()
  return hex(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(normalized)),
  )
}

/**
 * Where Gravatar's picture for a hash is, at the size of one copy of a face.
 * `d=404` makes Gravatar answer 404 where the address has none, instead of
 * drawing a stand-in of its own.
 */
export const gravatarUrl = (hash: string, size: FaceSize = 'large') =>
  `https://gravatar.com/avatar/${hash}?s=${GRAVATAR_SIDES[size]}&d=404`

/** How long an answer from Gravatar is kept, in seconds. */
export const GRAVATAR_KEEP_SECONDS = {
  /** A picture changes seldom. */
  image: 24 * 60 * 60,
  /** Short, so a Gravatar made later shows within the hour. */
  none: 60 * 60,
} as const

/** What was kept of an answer, and when. */
export type KeptGravatar = Readonly<{
  kind: 'image' | 'none'
  /** When it was fetched, in seconds. */
  at: number
}>

/** Whether a kept answer may still be used at `now`. */
export const isFresh = (kept: KeptGravatar, now: number) =>
  now >= kept.at && now - kept.at < GRAVATAR_KEEP_SECONDS[kept.kind]
