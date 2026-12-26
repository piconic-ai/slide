import type { Context } from 'hono'

/** Whether a script asked, and not a form without one. */
export const acceptsJson = (c: Context) =>
  c.req
    .header('Accept')
    ?.split(',')
    .some(
      (type) =>
        type.split(';', 1)[0].trim().toLowerCase() === 'application/json',
    )

const noStore = { 'Cache-Control': 'no-store' }

export function signedOut(
  c: Context,
  fallback: () => Response | Promise<Response>,
) {
  return acceptsJson(c)
    ? c.json({ error: 'sign_in' }, 401, noStore)
    : fallback()
}

export async function afterChange(
  c: Context,
  back: string,
  readState: () => Promise<
    { following: boolean } | { muted: boolean; following: boolean }
  >,
) {
  if (!acceptsJson(c)) return c.redirect(back, 303)
  return c.json(await readState(), 200, noStore)
}

/** A script asking for JSON gets an empty success; a plain form goes back. */
export function doneOrBack(c: Context, back: string) {
  return acceptsJson(c) ? c.body(null, 204, noStore) : c.redirect(back, 303)
}
