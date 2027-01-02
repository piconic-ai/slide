import { drizzle } from 'drizzle-orm/d1'
// @ts-expect-error -- a plain ES module without type declarations
import { signOwnerCookie } from '../../scripts/owner-cookie.mjs'
import { OWNER_SESSION_SECONDS } from '../../src/auth/config'
import { randomToken } from '../../src/auth/owner-session'
import { authSession } from '../../src/db/auth-schema'

/**
 * Signs a person in without the login page, which would send a letter, and answers with
 * the cookie of the session as `name=value`.
 */
export async function signIn(
  database: D1Database,
  { userId, secret, now }: { userId: string; secret: string; now: number },
): Promise<string> {
  const token = randomToken()
  const at = new Date(now)
  await drizzle(database)
    .insert(authSession)
    .values({
      id: crypto.randomUUID(),
      token,
      userId,
      createdAt: at,
      updatedAt: at,
      expiresAt: new Date(now + OWNER_SESSION_SECONDS * 1000),
    })
  return signOwnerCookie(token, secret)
}
