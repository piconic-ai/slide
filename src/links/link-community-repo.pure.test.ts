import { expect, it } from 'vitest'
import type { EventCommunityView } from '../communities/community'
import { handleSchema } from '../share/handle'
import { communityOfLink } from './link-community'
import type { StoredLink } from './store'

const repo = 'https://github.com/kfly8/slide'
const community: EventCommunityView = {
  id: 1,
  name: 'Readers',
  handle: handleSchema.parse('readers'),
  color: 'red',
  logoAt: null,
  coverAt: null,
}
const communities = {
  byHost: new Map<string, EventCommunityView>(),
  byRepo: new Map([[repo, community]]),
}
const other = (href: string): StoredLink => ({
  id: 'link',
  kind: 'other',
  url: href,
  href,
  title: null,
})

it.each([
  repo,
  'https://www.github.com/KFLY8/Slide/?tab=readme-ov-file',
  repo + '/',
])(
  'F30-AC94: F45-AC45: Given a link of no event whose address names a repository a community holds, When its community is read, Then it is that community (%s)',
  (href) => {
    expect(communityOfLink(other(href), new Map(), communities)).toBe(community)
  },
)

it.each([repo + '/issues/1', repo + '-other'])(
  'F30-AC90: Given a different address %s, When its community is read, Then it has none',
  (href) => {
    expect(communityOfLink(other(href), new Map(), communities)).toBeNull()
  },
)

it('F30-AC94: F45-AC45: Given a matching host and repository, When the link community is read, Then the host community is shown', () => {
  const host = { ...community, id: 2 }
  expect(
    communityOfLink(other(repo), new Map(), {
      ...communities,
      byHost: new Map([['github.com', host]]),
    }),
  ).toBe(host)
})

it('F30-AC94: F45-AC45: Given an event link to a held repository, When its community is read, Then the event community is shown', () => {
  const event = { ...community, id: 3 }
  expect(
    communityOfLink(
      { ...other(repo), kind: 'event', eventId: 42 },
      new Map([[42, event]]),
      communities,
    ),
  ).toBe(event)
})
