import { expect, test } from 'vitest'
import { revealPresentation } from './external-reveal'

const deck =
  '<main class="stage reveal"><div class="slides dark"><section>First</section></div></main>'
test('Given reveal.js slide markup, When the available HTML prefix includes the first slide, Then it identifies the page format', () => {
  expect(revealPresentation(deck)).toBe(true)
  expect(revealPresentation(deck.slice(0, deck.indexOf('First')))).toBe(true)
})
test.each([
  '<main class="reveal"><section>First</section></main>',
  deck.replace('slides dark', 'unrelated-slides'),
  deck.replace('<section>', '</div><section>'),
  '<!--' + deck + '-->',
  '<script>const example = ' + JSON.stringify(deck) + '</script>',
  '<template>' + deck + '</template>',
  '<noscript>' + deck + '</noscript>',
  '<svg>' + deck + '</svg>',
  '',
])(
  'Given a partial or inactive lookalike, When identifying the source format, Then it leaves normal page numbering alone (%s)',
  (html) => {
    expect(revealPresentation(html)).toBe(false)
  },
)
