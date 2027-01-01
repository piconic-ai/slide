import { expect, test } from 'vitest'
import { DELIVERED_KINDS, notificationSchema } from './notification'

const base = {
  id: 'n1',
  at: 10,
  readAt: null,
  actorHandle: 'alice',
  actorName: 'Alice',
  actorAvatar: {
    authorUserId: '1',
    uploadedAt: null,
    useGravatar: null,
    gravatarAt: null,
    gravatarFound: null,
  },
  deckSlug: 'talk',
  deckTitle: 'Talk',
  deploymentId: 'v1',
  targetSlug: null,
  targetTitle: null,
  communityId: null,
  communityHandle: null,
  communityName: null,
  communityLogoAt: null,
}
const community = {
  communityId: 7,
  communityHandle: 'kanagawapm',
  communityName: 'Kanagawa.pm',
  communityLogoAt: 42,
}

test('Given a community_published row with its community, When it is parsed, Then the output names the community and the slide', () => {
  expect(
    notificationSchema.parse({
      ...base,
      kind: 'community_published',
      ...community,
    }),
  ).toEqual({
    id: 'n1',
    at: 10,
    unread: true,
    actor: {
      handle: 'alice',
      name: 'Alice',
      avatarUrl: expect.stringMatching(/^\/avatars\/1\b/),
    },
    kind: 'community_published',
    deck: {
      handle: 'alice',
      slug: 'talk',
      title: 'Talk',
      deploymentId: 'v1',
    },
    community: {
      id: 7,
      handle: 'kanagawapm',
      name: 'Kanagawa.pm',
      logoAt: 42,
    },
  })
})

test('Given a community_published row, When the community is missing or the row cites a slide, Then it is rejected', () => {
  expect(
    notificationSchema.safeParse({ ...base, kind: 'community_published' })
      .success,
  ).toBe(false)
  expect(
    notificationSchema.safeParse({
      ...base,
      kind: 'community_published',
      ...community,
      targetSlug: 'other',
    }).success,
  ).toBe(false)
})

test.each(['cited', 'followee_published', 'followed'])(
  'Given a %s row, When it carries a community, Then it is rejected',
  (kind) => {
    const row = {
      ...base,
      kind,
      ...community,
      ...(kind === 'cited'
        ? { targetSlug: 'other', targetTitle: 'Other' }
        : {}),
      ...(kind === 'followed'
        ? { deckSlug: null, deckTitle: null, deploymentId: null }
        : {}),
    }
    expect(notificationSchema.safeParse(row).success).toBe(false)
  },
)

test.each([null, ''])(
  'Given somebody whose name is %j, When their notice is parsed, Then their handle stands for it',
  (actorName) => {
    const row = { ...base, kind: 'followee_published', actorName }
    expect(notificationSchema.parse(row).actor.name).toBe('alice')
  },
)

test('Given the delivered kinds, When they are listed, Then community_published is one of them', () => {
  expect(DELIVERED_KINDS).toContain('community_published')
})
