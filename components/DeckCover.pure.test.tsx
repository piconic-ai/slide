import { expect, test } from 'vitest'
import { DeckCover } from './DeckCover'

test('Given a name only, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCover name="My talk" coverUrl={null} />)).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span></span>',
  )
})

test('Given a cover URL, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCover name="My talk" coverUrl="/covers/a.jpg" />)).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span>',
  )
})

test('Given an empty name, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCover name="" coverUrl={null} />)).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true"></span></span>',
  )
})

test('Given reserved characters, When rendered, Then the markup is preserved', () => {
  expect(
    String(<DeckCover name={'A & <"B">'} coverUrl={'/c?a=1&b="2"'} />),
  ).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;&quot;B&quot;&gt;</span><img data-cover="" src="/c?a=1&amp;b=&quot;2&quot;" alt="" loading="lazy" referrerpolicy="no-referrer"/></span>',
  )
})

test('F03-AC10: Given a deck with a cover image, When its cover is drawn, Then the name sits on a face under the image, which is marked to be hidden when it fails', () => {
  const cover = String(<DeckCover name="My talk" coverUrl="/covers/a.jpg" />)
  const name = cover.indexOf(
    '<span class="deck-cover-name" aria-hidden="true">My talk</span>',
  )
  const image = cover.indexOf('<img')
  expect(name).toBeGreaterThan(-1)
  expect(image).toBeGreaterThan(name)
  expect(cover).toMatch(
    /<img\s+data-cover(?:="")?\s+src="\/covers\/a\.jpg"\s+alt=""/,
  )
  // The page policy runs no inline handler; /share.js hides a failed image.
  expect(cover).not.toContain('onerror')
})

test('F03-AC10: Given a deck without a cover image, When its cover is drawn, Then only the face with the name is there', () => {
  const cover = String(<DeckCover name="My talk" coverUrl={null} />)
  expect(cover).toContain('>My talk</span>')
  expect(cover).not.toContain('<img')
})

test('F46-AC49: Given holdName and a cover URL, When rendered, Then the cover holds its name', () => {
  const cover = String(<DeckCover name="My talk" coverUrl="/cover" holdName />)
  expect(cover).toContain('<span class="deck-cover" data-hold-name="">')
  expect(cover).toContain(
    '<noscript><span class="deck-cover-name" aria-hidden="true">My talk</span></noscript>',
  )
})

test('F46-AC49: Given holdName without a cover URL, When rendered, Then the cover shows its name', () => {
  const cover = String(<DeckCover name="My talk" coverUrl={null} holdName />)
  expect(cover).not.toContain('data-hold-name')
  expect(cover).not.toContain('<noscript>')
  expect(cover).toContain('>My talk</span>')
})
