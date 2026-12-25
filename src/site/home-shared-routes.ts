import { createFactory } from 'hono/factory'
import { z } from 'zod'
import type { CoverOf } from '../covers/small-cover-path'
import { SLIDE_COLOURS } from '../decks/slide-colours'
import { COMMUNITY_COLORS } from './cover-pattern'
import type { HomeLists } from './home-content'
import type { NoticeVariables } from '../maintenance/notice-middleware'

export type HomeEnv = { Bindings: Env; Variables: NoticeVariables }

// The home page reads noticeShown, a variable of this Env only, so its
// handlers are defined from a factory bound to it rather than the app's.
export const { defineHandler } = createFactory<HomeEnv>()

/** What the shared cache is asked for (home-cache.ts). */
export const sharedPartSchema = z.object({
  build: z.string(),
  lang: z.string(),
  generation: z.string(),
})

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

export const homeSlideSchema = z.strictObject({
  name: z.string(),
  href: z.string(),
  authorName: z.string(),
  authorHref: z.string(),
  handle: z.string(),
  slug: z.string(),
  publishedAt: z.string(),
  cover: z
    .strictObject({ kind: z.literal('deployment'), id: z.string() })
    .nullable(),
  ownCover: z.boolean(),
  colours: z.enum(SLIDE_COLOURS),
  previewPages: z.array(z.string()).readonly(),
  translationAllowed: z.boolean().optional(),
})

const coverSchema: z.ZodType<CoverOf> = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('deployment'), id: z.string() }),
  z.strictObject({ kind: z.literal('external-talk'), id: z.number() }),
])

/** The slides of the page as the shared cache kept them (home-cache-routes.ts). */
export const homeListsSchema: z.ZodType<HomeLists> = z.strictObject({
  posters: z.array(
    z.strictObject({
      title: z.string(),
      width: z.number(),
      href: z.string(),
      slides: z.array(
        z.strictObject({
          title: z.string(),
          href: z.string(),
          cover: coverSchema.nullable(),
          colours: z.enum(SLIDE_COLOURS),
        }),
      ),
    }),
  ),
  next: z.strictObject({ at: z.number(), key: z.string() }).nullable(),
  slides: z.array(homeSlideSchema),
  moreSlides: z.boolean(),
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
