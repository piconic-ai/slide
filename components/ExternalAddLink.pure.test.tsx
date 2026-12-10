import { expect, test } from 'vitest'
import { ExternalAddLink } from './ExternalAddLink'

// Rendered straight from the source, so the lines of the component are
// measured: the integration test reads the built template under dist/.
// This test checks the anchor's own decisions, not the BarefootJS marks.
test('F46-AC1: Given the button appearance, When rendered, Then the link is a secondary button to the given address', () => {
  expect(
    String(
      <ExternalAddLink
        href="/communities/1/external-talks/new"
        label="Add"
        appearance="button"
      />,
    ),
  ).toBe(
    '<a class="button-secondary" href="/communities/1/external-talks/new">Add</a>',
  )
})

test('F46-AC1: Given the text appearance, When rendered, Then the link keeps the text-link class and its label', () => {
  expect(
    String(
      <ExternalAddLink
        href="/communities/2/external-talks/new?meetingUrl=m"
        label="Add (A)"
        appearance="text"
      />,
    ),
  ).toBe(
    '<a class="community-add-external" href="/communities/2/external-talks/new?meetingUrl=m">Add (A)</a>',
  )
})

test('F46-AC1: Given a label with characters that need escaping, When rendered, Then the label and the address are escaped', () => {
  expect(
    String(
      <ExternalAddLink
        href={'/new?a=1&b="2"'}
        label={'Add <A & "B">'}
        appearance="button"
      />,
    ),
  ).toBe(
    '<a class="button-secondary" href="/new?a=1&amp;b=&quot;2&quot;">Add &lt;A &amp; &quot;B&quot;&gt;</a>',
  )
})
