import { expect, test } from 'vitest'
import { CommunityLogo } from './CommunityLogo'

test('F30-AC24: Given initials and an uploaded logo, When rendered, Then the HTML preserves their markup', () => {
  expect(
    String(
      <CommunityLogo
        {...{ name: '<k>', color: 'red', logoUrl: null, size: 96 }}
      />,
    ),
  ).toBe(
    '<span class="community-logo community-logo-96 tone-red tone-text-background" aria-hidden="true">&lt;</span>',
  )
  expect(
    String(
      <CommunityLogo
        {...{ name: '', color: 'yellow', logoUrl: null, size: 28 }}
      />,
    ),
  ).toBe(
    '<span class="community-logo community-logo-28 tone-yellow tone-text-foreground" aria-hidden="true"></span>',
  )
  expect(
    String(
      <CommunityLogo
        {...{ name: 'K', color: 'red', logoUrl: '/a?b=&<"', size: 48 }}
      />,
    ),
  ).toBe(
    '<img class="community-logo community-logo-48" src="/a?b=&amp;&lt;&quot;" alt="" width="48" height="48"/>',
  )
})
