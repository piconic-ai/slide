import { expect, test } from 'vitest'
import { DeckCard } from './DeckCard'

const deck = { name: 'My talk', href: '/@a/b', coverUrl: '/covers/a.jpg' }

const translation = { handle: 'a', slug: 'b' }
const marks = ' data-translation-handle="a" data-translation-slug="b"'
const held = marks + ' data-translation-hold=""'

test.each([
  { translation: undefined, attributes: '' },
  { translation: null, attributes: '' },
  { translation, attributes: held },
  { translation: { ...translation, hold: true }, attributes: held },
  { translation: { ...translation, hold: false }, attributes: marks },
])(
  'F50-AC157: Given $translation, When rendered, Then the card has exactly "$attributes" for translation',
  ({ translation, attributes }) => {
    const html = String(<DeckCard deck={deck} translation={translation} />)
    expect(html.split('>')[0]).toBe(`<li class="deck-card"${attributes}`)
  },
)

test('Given no meta, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCard deck={deck} />)).toBe(
    '<li class="deck-card"><a class="card-title" href="/@a/b"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span><span class="deck-name">My talk</span></a></li>',
  )
})

test('Given string meta, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCard deck={deck}>date</DeckCard>)).toBe(
    '<li class="deck-card"><a class="card-title" href="/@a/b"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span><span class="deck-name">My talk</span></a><p class="card-meta">date</p></li>',
  )
})

test('Given element meta, When rendered, Then the markup is preserved', () => {
  expect(
    String(
      <DeckCard deck={deck}>
        <a href="/x">X</a>
      </DeckCard>,
    ),
  ).toBe(
    '<li class="deck-card"><a class="card-title" href="/@a/b"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span><span class="deck-name">My talk</span></a><p class="card-meta"><a href="/x">X</a></p></li>',
  )
})

test('Given empty-string meta, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCard deck={deck}>{''}</DeckCard>)).toBe(
    '<li class="deck-card"><a class="card-title" href="/@a/b"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span><span class="deck-name">My talk</span></a></li>',
  )
})

test('Given an escaped title, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCard deck={{ ...deck, name: 'A & <"B">' }} />)).toBe(
    '<li class="deck-card"><a class="card-title" href="/@a/b"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;&quot;B&quot;&gt;</span><img data-cover="" src="/covers/a.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"/></span><span class="deck-name">A &amp; &lt;&quot;B&quot;&gt;</span></a></li>',
  )
})

test('Given a null cover, When rendered, Then the markup is preserved', () => {
  expect(String(<DeckCard deck={{ ...deck, coverUrl: null }} />)).toBe(
    '<li class="deck-card"><a class="card-title" href="/@a/b"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">My talk</span></span><span class="deck-name">My talk</span></a></li>',
  )
})

test.each([
  ['<script>alert(1)</script>', '&lt;script&gt;alert(1)&lt;/script&gt;'],
  ['"quoted" & more', '&quot;quoted&quot; &amp; more'],
  ['', ''],
  ['👩‍💻 絵文字', '👩‍💻 絵文字'],
])(
  'Given a deck named %j, When its card is drawn, Then the name is escaped on the face and under the cover',
  (name, escaped) => {
    const card = String(<DeckCard deck={{ ...deck, name }} />)
    expect(card).toContain(
      `<span class="deck-cover-name" aria-hidden="true">${escaped}</span>`,
    )
    expect(card).toContain(`<span class="deck-name">${escaped}</span>`)
    expect(card).toContain('<a class="card-title" href="/@a/b">')
    expect(card).not.toContain('class="card-meta"')
  },
)

test('Given a line about the deck, When its card is drawn, Then the line follows the link', () => {
  const card = String(
    <DeckCard deck={{ name: 'n', href: '/@a/b', coverUrl: null }}>
      2026年11月19日
    </DeckCard>,
  )
  expect(card).toMatch(/<\/a>\s*<p class="card-meta">2026年11月19日<\/p>/)
})
