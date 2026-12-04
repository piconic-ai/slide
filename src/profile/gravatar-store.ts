import type { GravatarAnswer } from './gravatar-client'
import type { FaceSize } from './face-size'
import type { KeptGravatar } from './gravatar'

/** Where the answer for one copy of a person's face is kept in R2. */
const keyOf = (userId: string, size: FaceSize) =>
  size === 'small' ? `gravatar-small/${userId}` : `gravatar/${userId}`

/** Every object Gravatar's answers for a person are kept in. */
export const gravatarKeys = (userId: string) => [
  keyOf(userId, 'large'),
  keyOf(userId, 'small'),
]

/** An answer kept earlier: what it said, when, and the picture if it had one. */
export type CachedGravatar = Readonly<{
  kept: KeptGravatar
  /** The picture, for a kept `image`; null for `none`. */
  picture: Readonly<{ body: ReadableStream; contentType: string }> | null
}>

/**
 * The answer kept for one copy of a person's face, fresh or not; null when
 * none is kept.
 */
export async function readCachedGravatar(
  bucket: R2Bucket,
  userId: string,
  size: FaceSize = 'large',
): Promise<CachedGravatar | null> {
  const object = await bucket.get(keyOf(userId, size))
  if (!object) return null
  const at = Number(object.customMetadata?.at)
  if (!Number.isInteger(at)) return null
  if (object.customMetadata?.kind === 'none')
    return { kept: { kind: 'none', at }, picture: null }
  return {
    kept: { kind: 'image', at },
    picture: {
      body: object.body,
      contentType: object.httpMetadata?.contentType ?? 'image/jpeg',
    },
  }
}

/**
 * Keeps an answer that settled something: a picture, or that there is none.
 * An answer that could not be had is not kept, so the next look asks again.
 */
export async function keepGravatar(
  bucket: R2Bucket,
  userId: string,
  answer: GravatarAnswer,
  now: number,
  size: FaceSize = 'large',
): Promise<void> {
  if (answer.kind === 'unreachable') return
  await bucket.put(
    keyOf(userId, size),
    answer.kind === 'image' ? answer.bytes : '',
    {
      httpMetadata:
        answer.kind === 'image'
          ? { contentType: answer.contentType }
          : undefined,
      customMetadata: { kind: answer.kind, at: String(now) },
    },
  )
}

/** Forgets what was kept for a person (when they leave or turn Gravatar off). */
export const forgetGravatar = (bucket: R2Bucket, userId: string) =>
  bucket.delete(gravatarKeys(userId))
