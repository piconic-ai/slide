import { expect, test } from 'vitest'
import { SiteHeader } from './SiteHeader'

test('Given SiteHeader with the default account, When rendered, Then the sign-in fallback is shown', () => {
  expect(String(<SiteHeader lang="en" />)).toContain(
    '<noscript><a href="/login">Sign in</a></noscript>',
  )
})
