import { createFactory } from 'hono/factory'
import { z } from 'zod'
import { COMMUNITY_COLORS } from './cover-pattern'
import type { NoticeVariables } from '../maintenance/notice-middleware'

export type HomeEnv = { Bindings: Env; Variables: NoticeVariables }

// The home page reads noticeShown, a variable of this Env only, so its
// handlers are defined from a factory bound to it rather than the app's.
export const { defineHandler } = createFactory<HomeEnv>()

export const recentDeckSchema = z.strictObject({
  translationAllowed: z.boolean().optional(),
  name: z.string(),
  href: z.string(),
  handle: z.string(),
  slug: z.string(),
  authorHref: z.string(),
  authorAvatarUrl: z.string(),
  publishedAt: z.string(),
  coverUrl: z.string().nullable(),
  previewPages: z.array(z.string()).readonly().optional(),
  citedBy: z.number(),
})

export const cardImageSchema = z.strictObject({
  kind: z.literal('image'),
  url: z.string(),
})

export const cardLogoSchema = z.discriminatedUnion('kind', [
  cardImageSchema,
  z.strictObject({
    kind: z.literal('initial'),
    letter: z.string(),
    className: z.string(),
  }),
])

export const cardCommunitySchema = z.strictObject({
  name: z.string(),
  href: z.string(),
  color: z.enum(COMMUNITY_COLORS),
})
