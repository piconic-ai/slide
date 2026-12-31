/**
 * What the bucket holds that is not copied (docs/dev/backup.md). Everything
 * else is, so that a prefix added later is covered without a change here.
 *
 * - `gravatar/`, `gravatar-small/`: a cache of a picture another service
 *   holds, at two sizes; it is fetched again when it is missing.
 * - `exports/`: the locks that keep one export at a time, which last minutes.
 * - `translated-shots/`: pictures of public slides in another language, which are
 *   taken again when they are missing.
 */
const LEFT_OUT = [
  'gravatar/',
  'gravatar-small/',
  'exports/',
  'translated-shots/',
] as const

/** Whether the backup copies the object under this key. */
export const isBackedUp = (key: string): boolean =>
  !LEFT_OUT.some((prefix) => key.startsWith(prefix))
