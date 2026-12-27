import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { profileCard } from './pages'

const profile = {
  name: 'Kenta',
  avatarUrl: null,
  location: null,
  website: null,
  links: [],
  bio: null,
  useGravatar: true,
}

test('Given a profile without a picture, When the card is rendered, Then the first letter of the name stands in and no color block is used', () => {
  const card = String(profileCard('kfly8', profile, 'en'))
  expect(card).toContain('portrait-initial')
  expect(card).toContain('>K</span')
  expect(card).not.toContain('color-block')
  expect(card).not.toContain('<img')
})

test('Given a profile with a picture, When the card is rendered, Then the picture lies over the letter, which stays for when it cannot be read', () => {
  const card = String(
    profileCard('kfly8', { ...profile, avatarUrl: '/faces/1' }, 'ja'),
  )
  expect(card).toContain('<img')
  expect(card).toContain('portrait-initial')
  expect(card).toContain('data-cover')
})

/** What stands under the name, each part as its words. */
function underName(card: string) {
  const { children } = parseDocument(card)
  const facts = DomUtils.findOne(
    ({ attribs }) => attribs.class === 'facts',
    children,
  )
  return DomUtils.getElementsByTagName('li', facts!).map((item) =>
    DomUtils.textContent(item).trim(),
  )
}

test('F21-AC60 F21-AC70: Given a profile with only a name, When the card is rendered, Then the name is the heading, and only the handle stands under it', () => {
  const card = String(profileCard('kfly8', profile, 'en'))
  const [heading] = DomUtils.getElementsByTagName(
    'h1',
    parseDocument(card).children,
  )
  expect(DomUtils.textContent(heading!)).toBe('Kenta')
  expect(underName(card)).toEqual(['@kfly8'])
  expect(card).not.toContain('profile-bio')
  expect(card).not.toContain('<a')
})

test('F21-AC70: Given somebody who wrote no name, or no profile at all, When the card is rendered, Then their handle is the heading, once', () => {
  for (const nobody of [null, { ...profile, name: '' }]) {
    const card = String(profileCard('kfly8', nobody, 'ja'))
    expect(card.match(/@kfly8/g)).toHaveLength(1)
    expect(underName(card)).toEqual([])
    expect(card).toMatch(/portrait-initial[^>]*>\s*K/)
  }
})

test('F21-AC58 F21-AC70: Given all that can be written, When the card is rendered in English, Then the place, the website and the other links follow the handle, and what leads outside is marked so', () => {
  const card = String(
    profileCard(
      'kfly8',
      {
        ...profile,
        location: 'Tokyo',
        website: 'https://example.com/',
        links: ['https://bsky.app/profile/k', 'https://github.com/k'],
      },
      'en',
      null,
      true,
    ),
  )
  expect(underName(card)).toEqual([
    '@kfly8',
    'Location: Tokyo',
    'example.com',
    'bsky.app/profile/k',
    'github.com/k',
    'Follows you',
  ])
  expect(card.match(/rel="nofollow noopener noreferrer ugc"/g)).toHaveLength(3)
})
