import { expect, test } from 'vitest'
import type { EventCommunityView } from '../communities/community'
import { linkRowOf } from './link-row'

const community = { name: 'Readers' } as EventCommunityView
const link = {
  id: '1',
  kind: 'article',
  url: 'https://notes.example/a?utm_source=x',
  href: 'https://notes.example/a',
  title: 'Notes',
} as const

test('F27-AC93, F45-AC60: Given a link of no community, When it is shown, Then it leads to the site, whose name stands under its title, and beside that to its page where there is one', () => {
  const alone = {
    kind: 'article',
    to: 'site',
    href: 'https://notes.example/a',
    title: 'Notes',
    under: 'notes.example',
    pagePath: undefined,
    post: null,
  }
  expect(linkRowOf(link)).toEqual(alone)
  const pagePath = '/link/notes.example/a'
  expect(linkRowOf({ ...link, pagePath })).toEqual({ ...alone, pagePath })
})

test('F27-AC93, F27-AC95: Given a link with no title, When it is shown, Then the site is its title, and is not said again under it', () => {
  expect(linkRowOf({ ...link, title: null })).toMatchObject({
    title: 'notes.example',
    under: null,
  })
})

test('F45-AC61: Given a link of a community, When it is shown, Then it leads to its page of links and nowhere else, with the community under its title, or under the site', () => {
  const pagePath = '/link/notes.example/a'
  const held = {
    kind: 'article',
    to: 'page',
    href: pagePath,
    title: 'Notes',
    under: 'Readers',
  }
  expect(linkRowOf({ ...link, pagePath, community })).toEqual(held)
  expect(linkRowOf({ ...link, title: null, pagePath, community })).toEqual({
    ...held,
    title: 'notes.example',
  })
})

test('F03-AC210, F45-AC61: Given a post on X, When it is shown, Then the post stands in its place, unless it leads to the page of a community', () => {
  const href = 'https://x.com/speaker/status/20'
  const post = { ...link, kind: 'other', url: href, href } as const
  expect(linkRowOf(post)).toMatchObject({ to: 'site', post: '20' })
  const pagePath = '/link/x.com/speaker/status/20'
  expect(linkRowOf({ ...post, pagePath })).toMatchObject({ post: '20' })
  expect(linkRowOf({ ...post, pagePath, community })).not.toHaveProperty('post')
})
