import { createFactory } from 'hono/factory'
import { z } from 'zod'
import type { Context } from 'hono'
import { handleSchema } from '../share/handle'
import { profilePath } from '../share/path'
import type { ModeratorNotice } from './moderator-text'
import { adminRequest } from './edit-shared-routes'

export type ModeratorEnv = {
  Bindings: Env
  Variables: { admin: NonNullable<Awaited<ReturnType<typeof adminRequest>>> }
}

// The middleware sets admin for the handlers.
export const { defineHandler } = createFactory<ModeratorEnv>()

export const moderatorSchema = z.strictObject({
  userId: z.string(),
  handle: handleSchema,
  name: z.string().nullable(),
})

export function mutationResult(
  c: Context<ModeratorEnv>,
  notice: ModeratorNotice,
) {
  if (c.req.header('Accept') === 'application/json') {
    const changed =
      notice === 'moderator-added' || notice === 'moderator-removed'
    return c.json({ notice }, changed ? 200 : 409)
  }
  return c.redirect(
    profilePath(c.get('admin').community.handle) +
      '/edit?notice=' +
      notice +
      '#community-moderators',
    303,
  )
}
