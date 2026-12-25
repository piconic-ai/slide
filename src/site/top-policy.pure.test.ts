import { expect, test } from 'vitest'
import { homePagePolicy, topPagePolicy } from '../decks/pages'
import { policyCovers } from './router-policy'

const CONTENT = new URL('https://content.example')
const directive = (policy: string, name: string) =>
  policy
    .split('; ')
    .find((part) => part.startsWith(`${name} `))
    ?.split(' ')
    .slice(1)

test('F44-AC31, F44-AC54: Given the policy that the lists share, When the one of the top page is made, Then only styles and images differ, the images of any site among them for the covers that lie there', () => {
  const differs = /^(style|img)-src /
  const others = (policy: string) =>
    policy.split('; ').filter((part) => !differs.test(part))
  for (const content of [CONTENT, null]) {
    const shared = homePagePolicy(content)
    const top = topPagePolicy(content)
    expect(others(top)).toEqual(others(shared))
    expect(directive(top, 'style-src')).toEqual(["'self'"])
    expect(directive(top, 'img-src')).toEqual([
      ...directive(shared, 'img-src')!,
      'https:',
    ])
  }
})

test('F44-AC31: Given the two policies, When a move between their pages is judged, Then only a page that may show the images of any site leads to the top page without a page load', () => {
  // The pages that share the policy serve it with style-src 'self'.
  const shared = homePagePolicy(CONTENT).replace(
    "style-src 'unsafe-inline'",
    "style-src 'self'",
  )
  const top = topPagePolicy(CONTENT)
  expect(policyCovers(top, shared, false)).toBe(true)
  expect(policyCovers(shared, top, false)).toBe(false)
  expect(policyCovers(`${shared} https:`, top, false)).toBe(true)
})

test.each([
  ['https://content.example', 'https://*.content.example'],
  ['http://localhost:8794', 'http://*.localhost:8794'],
])(
  'Given the content origin %s, When the policy the lists share is made, Then images come only from the service and deployment origins, and nothing is framed',
  (contentOrigin, source) => {
    const policy = homePagePolicy(new URL(contentOrigin))

    expect(policy.split('; ')).toContain(`img-src 'self' ${source}`)
    expect(policy).not.toContain('frame-src')
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("frame-ancestors 'none'")
  },
)

test('Given no content origin, When the policy the lists share is made, Then images come only from the service itself', () => {
  expect(homePagePolicy(null).split('; ')).toContain("img-src 'self'")
})
