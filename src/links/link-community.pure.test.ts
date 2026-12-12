import { expect, it } from 'vitest'
import type { EventCommunityView } from '../communities/community'
import { handleSchema } from '../share/handle'
import { communityOfLink, withCommunities } from './link-community'
import type { StoredLink } from './store'

const href = 'https://Group.CONNPASS.com/event/42/'
const other: StoredLink = {
  id: 'a',
  kind: 'other',
  url: href,
  href,
  title: null,
}
const event: StoredLink = { ...other, kind: 'event', eventId: 42 }
const community: EventCommunityView = {
  id: 1,
  handle: handleSchema.parse('group'),
  name: 'Group',
  color: 'red',
  logoAt: null,
  coverAt: null,
}
const events = new Map([[42, community]])
const hostCommunity = { ...community, id: 2 }
const hosts = {
  byHost: new Map([['group.connpass.com', hostCommunity]]),
  byRepo: new Map<string, typeof community>(),
}

it('F45-AC45: event links use the event community even when their host matches', () => {
  expect(communityOfLink(event, events, hosts)).toBe(community)
  expect(communityOfLink({ ...event, eventId: 7 }, events, hosts)).toBeNull()
})

it('F45-AC45: other links with event URLs use their case-normalized host and preserve www', () => {
  expect(communityOfLink(other, events, hosts)).toBe(hostCommunity)
  expect(
    communityOfLink(
      { ...other, href: 'https://www.group.connpass.com/event/42/' },
      events,
      hosts,
    ),
  ).toBeNull()
})

it('F45-AC45: empty maps give neither kind a community', () => {
  for (const link of [event, other])
    expect(
      communityOfLink(link, new Map(), {
        byHost: new Map(),
        byRepo: new Map(),
      }),
    ).toBeNull()
})

it('F45-AC45: only links with both a page and a match receive a community', () => {
  const shown = { ...other, pagePath: '/links/group' }
  const unmatched = { ...shown, href: 'https://example.org' }
  expect(
    withCommunities([event, shown, unmatched], events, hosts),
  ).toStrictEqual([event, { ...shown, community: hostCommunity }, unmatched])
})
