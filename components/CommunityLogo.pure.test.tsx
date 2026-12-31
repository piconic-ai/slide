import { expect, test } from 'vitest'
import { CommunityLogo } from './CommunityLogo'

test.each([
  ['<k>', 64, '&lt;'],
  ['', 28, ''],
  ['hono 部', 48, 'H'],
] as const)(
  'F30-AC100: Given a community called %j without a logo, When it is drawn at %i, Then the first letter of the name stands for it, for the eye alone',
  (name, size, letter) => {
    expect(
      String(
        <CommunityLogo {...{ name: { text: name }, logoUrl: null, size }} />,
      ),
    ).toBe(
      `<span class="community-logo community-logo-${size}" aria-hidden="true">${letter}</span>`,
    )
  },
)

test('F30-AC100: Given an uploaded logo, When it is drawn, Then it is an image of that size, without a name of its own', () => {
  expect(
    String(
      <CommunityLogo
        {...{ name: { text: 'K' }, logoUrl: '/a?b=&<"', size: 48 }}
      />,
    ),
  ).toBe(
    '<img class="community-logo community-logo-48" src="/a?b=&amp;&lt;&quot;" alt="" width="48" height="48"/>',
  )
})
