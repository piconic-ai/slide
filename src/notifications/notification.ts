import { z } from 'zod'
import { deckSlugSchema } from '../decks/deck-id'
import { authorAvatarUrl, authorFaceColumns } from '../profile/face'
import { handleSchema } from '../share/handle'

export const NOTIFICATION_KINDS = [
  'cited',
  'followee_published',
  'followed',
  'community_published',
] as const
export const notificationKindSchema = z.enum(NOTIFICATION_KINDS)
export type NotificationKind = z.infer<typeof notificationKindSchema>
export const DELIVERED_KINDS = [
  'cited',
  'followee_published',
  'followed',
  'community_published',
] as const satisfies readonly NotificationKind[]

const noCommunity = {
  communityId: z.null(),
  communityHandle: z.null(),
  communityName: z.null(),
  communityLogoAt: z.null(),
}
const common = z.object({
  id: z.string(),
  at: z.number().int(),
  readAt: z.number().int().nullable(),
  actorHandle: handleSchema,
  actorName: z.string().nullable(),
  actorAvatar: authorFaceColumns.transform(authorAvatarUrl),
})
const published = common.extend({
  kind: z.literal('followee_published'),
  deckSlug: deckSlugSchema,
  deckTitle: z.string().nullable(),
  deploymentId: z.string(),
  targetSlug: z.null(),
  targetTitle: z.null(),
  ...noCommunity,
})
const cited = published.extend({
  kind: z.literal('cited'),
  targetSlug: deckSlugSchema,
  targetTitle: z.string().nullable(),
})
const communityPublished = published.extend({
  kind: z.literal('community_published'),
  communityId: z.number().int(),
  communityHandle: handleSchema,
  communityName: z.string(),
  communityLogoAt: z.number().int().nullable(),
})
const followed = common.extend({
  kind: z.literal('followed'),
  deckSlug: z.null(),
  deckTitle: z.null(),
  deploymentId: z.null(),
  targetSlug: z.null(),
  targetTitle: z.null(),
  ...noCommunity,
})

export const notificationSchema = z
  .discriminatedUnion('kind', [cited, published, communityPublished, followed])
  .transform((row) => {
    const fields = {
      id: row.id,
      at: row.at,
      unread: row.readAt === null,
      actor: {
        handle: row.actorHandle,
        name: row.actorName || row.actorHandle,
        avatarUrl: row.actorAvatar,
      },
    }
    if (row.kind === 'followed') return { ...fields, kind: row.kind } as const
    const deck = {
      handle: row.actorHandle,
      slug: row.deckSlug,
      title: row.deckTitle,
      deploymentId: row.deploymentId,
    }
    if (row.kind === 'followee_published')
      return { ...fields, kind: row.kind, deck } as const
    if (row.kind === 'community_published')
      return {
        ...fields,
        kind: row.kind,
        deck,
        community: {
          id: row.communityId,
          handle: row.communityHandle,
          name: row.communityName,
          logoAt: row.communityLogoAt,
        },
      } as const
    return {
      ...fields,
      kind: row.kind,
      deck,
      target: { slug: row.targetSlug, title: row.targetTitle },
    } as const
  })

export type Notification = z.infer<typeof notificationSchema>
