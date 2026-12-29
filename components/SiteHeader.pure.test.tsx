import { expect, test } from 'vitest'
import { SiteHeader } from './SiteHeader'

test('Given SiteHeader with the default account, When rendered, Then the way in is offered without scripts', () => {
  expect(
    String(<SiteHeader lang="en" url={new URL('https://example.test/')} />),
  ).toContain('<noscript><a href="/login">Sign in</a></noscript>')
})
