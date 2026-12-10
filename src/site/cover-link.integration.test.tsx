/** @jsxImportSource hono/jsx */
import { expect, it } from 'vitest'
import { CoverLink } from '@/components/CoverLink'
import { withoutBfMarks } from './test-bf-marks'

const cases = [
  {
    label: 'an image',
    props: {
      name: 'Slide',
      href: '/x',
      image: '/cover',
    },
    expected:
      '<a class="card-cover compact-slide" href="/x" aria-label="Slide"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Slide</span><img data-cover="" src="/cover" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a>',
  },
  {
    label: 'no image',
    props: {
      name: 'Slide',
      href: '/x',
      image: null,
    },
    expected:
      '<a class="card-cover compact-slide" href="/x" aria-label="Slide"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Slide</span></span></a>',
  },
  {
    label: 'an id',
    props: {
      name: 'Slide',
      href: '/x',
      image: null,
      id: 'talk',
    },
    expected:
      '<a id="talk" class="card-cover compact-slide" href="/x" aria-label="Slide"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Slide</span></span></a>',
  },
  {
    label: 'a name requiring escaping',
    props: {
      name: 'A & <B> "C"',
      href: '/x',
      image: null,
    },
    expected:
      '<a class="card-cover compact-slide" href="/x" aria-label="A &amp; &lt;B&gt; &quot;C&quot;"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;B&gt; &quot;C&quot;</span></span></a>',
  },
  {
    label: 'an empty name',
    props: {
      name: '',
      href: '/x',
      image: null,
    },
    expected:
      '<a class="card-cover compact-slide" href="/x" aria-label=""><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true"></span></span></a>',
  },
  {
    label: 'a link query',
    props: {
      name: 'Slide',
      href: '/x?a=1&b=2',
      image: null,
    },
    expected:
      '<a class="card-cover compact-slide" href="/x?a=1&amp;b=2" aria-label="Slide"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Slide</span></span></a>',
  },
  {
    label: 'an image query',
    props: {
      name: 'Slide',
      href: '/x',
      image: '/cover?a=1&b=2',
    },
    expected:
      '<a class="card-cover compact-slide" href="/x" aria-label="Slide"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Slide</span><img data-cover="" src="/cover?a=1&amp;b=2" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a>',
  },
]

it.each(cases)(
  'F46-AC45 F45-AC9 F30-AC67: Given $label, when rendered, then the cover link preserves its HTML',
  ({ props, expected }) => {
    expect(withoutBfMarks(String(<CoverLink {...props} />))).toBe(expected)
  },
)

it('Given identical props, when rendered twice, then the cover links match after removing marks', () => {
  const props = { name: 'Slide', href: '/x', image: null }
  const first = String(<CoverLink {...props} />)
  const second = String(<CoverLink {...props} />)
  expect(withoutBfMarks(first)).toBe(withoutBfMarks(second))
})
