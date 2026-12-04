import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import { profilePictures } from '../db/schema'
import { gravatarKeys } from './gravatar-store'

/** Where an author's uploaded picture lives in R2. */
export const pictureKey = (userId: string) => `avatars/${userId}`

/** Where the small copy of an author's uploaded picture lives in R2. */
export const smallPictureKey = (userId: string) => `avatars-small/${userId}`

/** Every object an author's uploaded picture is kept in. */
export const pictureKeys = (userId: string) => [
  pictureKey(userId),
  smallPictureKey(userId),
]

/**
 * When the author's uploaded picture was put up, or null without one. In
 * milliseconds since 0048 (seconds in rows written before): the time is the
 * picture's version in its address, so it must differ between any two
 * pictures, even ones a second apart.
 */
export async function readPictureTime(
  database: D1Database,
  userId: string,
): Promise<number | null> {
  const row = await drizzle(database)
    .select({ at: profilePictures.uploaded_at })
    .from(profilePictures)
    .where(eq(profilePictures.user_id, userId))
    .get()
  return row?.at ?? null
}

/**
 * Keeps the author's picture and its small copy, replacing the ones before
 * them. Without a small copy, the one before is taken away, so it never
 * stands for the new picture (the large one is served in its place). The
 * objects go first, so a row never names a picture that was not written.
 * When the small copy or the row then cannot be written, a picture that
 * nobody had before is taken away again, so no object is left that no row
 * names; for someone who had one, the small copy is taken away, so the small
 * address shows the same picture as the large one. `now` is in
 * milliseconds, the picture's version in its address (`facePath`).
 */
export async function savePicture(
  stores: Readonly<{ database: D1Database; bucket: R2Bucket }>,
  input: Readonly<{
    userId: string
    bytes: Uint8Array
    /** The 96 by 96 copy, or null when none was sent. */
    small: Uint8Array | null
    contentType: string
    now: number
  }>,
): Promise<void> {
  const hadPicture =
    (await readPictureTime(stores.database, input.userId)) !== null
  await stores.bucket.put(pictureKey(input.userId), input.bytes, {
    httpMetadata: { contentType: input.contentType },
  })
  const small = smallPictureKey(input.userId)
  try {
    if (input.small)
      await stores.bucket.put(small, input.small, {
        httpMetadata: { contentType: input.contentType },
      })
    else await stores.bucket.delete(small)
    await drizzle(stores.database)
      .insert(profilePictures)
      .values({ user_id: input.userId, uploaded_at: input.now })
      .onConflictDoUpdate({
        target: profilePictures.user_id,
        set: { uploaded_at: input.now },
      })
  } catch (error) {
    // Nobody had a picture: nothing is left. Someone had one: the large
    // object is already the new picture, so the small copy goes and the
    // small address serves that picture too, never an older copy beside it.
    await stores.bucket
      .delete(hadPicture ? [small] : pictureKeys(input.userId))
      .catch(() => {})
    throw error
  }
}

/**
 * Takes the author's uploaded picture away. The row goes first: it is what
 * says a picture exists, so a failed delete leaves an object nothing reads.
 * Returns whether there was a picture.
 */
export async function removePicture(
  stores: Readonly<{ database: D1Database; bucket: R2Bucket }>,
  userId: string,
): Promise<boolean> {
  const removed = await drizzle(stores.database)
    .delete(profilePictures)
    .where(eq(profilePictures.user_id, userId))
    .returning({ id: profilePictures.user_id })
  await stores.bucket.delete(pictureKeys(userId))
  return removed.length > 0
}

/** The stored picture's bytes, or null when the object is not there. */
export const readPictureObject = (bucket: R2Bucket, userId: string) =>
  bucket.get(pictureKey(userId))

/** The stored small copy's bytes, or null when there is none. */
export const readSmallPictureObject = (bucket: R2Bucket, userId: string) =>
  bucket.get(smallPictureKey(userId))

/** Whether the small copy of a person's picture is kept. */
export const hasSmallPicture = async (bucket: R2Bucket, userId: string) =>
  (await bucket.head(smallPictureKey(userId))) !== null

/**
 * Erases everything R2 holds for a person's face: the picture they uploaded,
 * its small copy and the Gravatar pictures kept for them (F28-AC52).
 */
export const deleteFaces = (bucket: R2Bucket, userId: string) =>
  bucket.delete([...pictureKeys(userId), ...gravatarKeys(userId)])
