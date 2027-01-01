/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { DeckCover } from '@/components/DeckCover'
import { withoutBfMarks } from './test-bf-marks'

test('Given a name only, When rendered, Then the markup is preserved', () => {
  expect(
    withoutBfMarks(String(<DeckCover name="My talk" coverUrl={null} />)),
  ).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span></span>',
  )
})

test('Given a cover URL, When rendered, Then the markup is preserved', () => {
  expect(
    withoutBfMarks(
      String(<DeckCover name="My talk" coverUrl="/covers/a.jpg" />),
    ),
  ).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span>',
  )
})

test('Given an empty name, When rendered, Then the markup is preserved', () => {
  expect(withoutBfMarks(String(<DeckCover name="" coverUrl={null} />))).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true"></span></span>',
  )
})

test('Given reserved characters, When rendered, Then the markup is preserved', () => {
  expect(
    withoutBfMarks(
      String(<DeckCover name={'A & <"B">'} coverUrl={'/c?a=1&b="2"'} />),
    ),
  ).toBe(
    '<span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;&quot;B&quot;&gt;</span><img data-cover="" src="/c?a=1&amp;b=&quot;2&quot;" alt="" loading="lazy" referrerpolicy="no-referrer"/></span>',
  )
})

test('F03-AC10: Given a deck with a cover image, When its cover is drawn, Then the name sits on a face under the image, which is marked to be hidden when it fails', () => {
  const cover = withoutBfMarks(
    String(<DeckCover name="My talk" coverUrl="/covers/a.jpg" />),
  )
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
  const cover = withoutBfMarks(
    String(<DeckCover name="My talk" coverUrl={null} />),
  )
  expect(cover).toContain('>My talk</span>')
  expect(cover).not.toContain('<img')
})

test.each([
  ['<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'],
  ['"quoted" & more', '&quot;quoted&quot; &amp; more'],
  ['👩‍💻 絵文字', '👩‍💻 絵文字'],
])(
  'Given a deck named %j, When its cover is drawn, Then the name is escaped on the face',
  (name, escaped) => {
    const cover = withoutBfMarks(
      String(<DeckCover name={name} coverUrl={null} />),
    )
    expect(cover).toContain(
      `<span class="deck-cover-name" aria-hidden="true">${escaped}</span>`,
    )
  },
)
