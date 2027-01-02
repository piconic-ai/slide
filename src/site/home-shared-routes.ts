import { createFactory } from 'hono/factory'
import { z } from 'zod'
import type { CoverOf } from '../covers/small-cover-path'
import { SLIDE_COLOURS } from '../decks/slide-colours'
import type { HomeLists } from './home-content'
import { LANGS } from './i18n'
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

const coverAuthorSchema = z.strictObject({
  initial: z.string(),
  avatarUrl: z.string().nullable(),
})

export const homeSlideSchema = z.strictObject({
  name: z.string(),
  href: z.string(),
  speaker: z.string().nullable(),
  author: coverAuthorSchema,
  event: z.string().nullable(),
  authorName: z.string(),
  authorHref: z.string(),
  handle: z.string(),
  slug: z.string(),
  publishedAt: z.string(),
  cover: z
    .strictObject({
      kind: z.literal('deployment'),
      id: z.string(),
      language: z.enum(LANGS).optional(),
    })
    .nullable(),
  ownCover: z.boolean(),
  colours: z.enum(SLIDE_COLOURS),
  previewPages: z.array(z.string()).readonly(),
  translated: z.string().optional(),
  translationAllowed: z.boolean().optional(),
})

const coverSchema: z.ZodType<CoverOf> = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('deployment'),
    id: z.string(),
    language: z.enum(LANGS).optional(),
  }),
  z.strictObject({ kind: z.literal('external-talk'), id: z.number() }),
])

/** The slides of the page as the shared cache kept them (home-cache-routes.ts). */
export const homeListsSchema: z.ZodType<HomeLists> = z.strictObject({
  posters: z.array(
    z.strictObject({
      title: z.string(),
      original: z.string().optional(),
      href: z.string(),
      slides: z.array(
        z.strictObject({
          title: z.string(),
          href: z.string(),
          speaker: z.string().nullable(),
          author: coverAuthorSchema.optional(),
          event: z.string().nullable(),
          cover: coverSchema.nullable(),
          ownCover: z.boolean(),
          colours: z.enum(SLIDE_COLOURS),
          translated: z.string().optional(),
        }),
      ),
    }),
  ),
  next: z.strictObject({ at: z.number(), key: z.string() }).nullable(),
  slides: z.array(homeSlideSchema),
  moreSlides: z.boolean(),
})
