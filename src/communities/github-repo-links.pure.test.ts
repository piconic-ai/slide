import { expect, test } from 'vitest'
import {
  checkCommunityLink,
  checkCommunityLinks,
  isPublicHost,
} from './link-rules'

const repository = 'https://github.com/kfly8/slide'
const calendar = 'https://api.luma.com/ics/get?entity=calendar&id=cal-7iVMZ4Jm'

test('F30-AC82: Given each of the five kinds, When it is checked, Then it is kept as its kind', () => {
  for (const [kind, url, host] of [
    ['connpass', 'https://kanagawapm.connpass.com/', 'kanagawapm.connpass.com'],
    [
      'doorkeeper',
      'https://rubykaigi.doorkeeper.jp/',
      'rubykaigi.doorkeeper.jp',
    ],
    ['luma', calendar, null],
    ['github', repository, null],
    ['web', 'https://kanagawa.pm/', 'kanagawa.pm'],
  ] as const) {
    expect(checkCommunityLink(url)).toEqual({
      ok: true,
      link: { kind, url, host },
    })
  }
})

test('F30-AC83: Given the public host list, When hosts are checked, Then github.com is not in the list and x.com is', () => {
  expect(isPublicHost('github.com')).toBe(false)
  expect(isPublicHost('x.com')).toBe(true)
})

test.each([
  'https://gist.github.com/',
  'https://gist.github.com/kfly8/abc',
  'https://api.github.com/repos/kfly8/slide',
  'https://docs.github.com/',
])(
  'F30-AC84: Given a subdomain of github.com other than www, When %s is checked, Then it is refused as a site anyone uses',
  (url) => {
    expect(checkCommunityLink(url)).toEqual({
      ok: false,
      reason: 'public_host',
    })
  },
)

test('F30-AC84: Given a GitHub Pages site, When it is checked, Then it is kept as web', () => {
  const url = 'https://kfly8.github.io/'
  expect(checkCommunityLink(url)).toEqual({
    ok: true,
    link: { kind: 'web', url, host: 'kfly8.github.io' },
  })
})

test.each([
  'https://u@github.com/kfly8/slide',
  'https://:pass@github.com/kfly8/slide',
  'https://github.com:8443/kfly8/slide',
])(
  'F30-AC84: Given a user, a password or a port on github.com, When %s is checked, Then it is refused as invalid',
  (url) => {
    expect(checkCommunityLink(url)).toEqual({ ok: false, reason: 'invalid' })
  },
)

test('F30-AC85: Given two spellings of one repository, When the list is checked, Then it is kept once', () => {
  const check = checkCommunityLinks([
    'http://www.GitHub.com/KFLY8/Slide/?tab=readme-ov-file#x',
    repository,
  ])
  expect(check.ok && check.links).toEqual([
    { kind: 'github', url: repository, host: null },
  ])
})

test.each([
  ['F30-AC86', 'https://github.com/', 'github_not_repo'],
  ['F30-AC86', 'https://www.github.com/', 'github_not_repo'],
  ['F30-AC86', 'https://github.com/kfly8', 'github_not_repo'],
  ['F30-AC87', 'https://github.com/orgs/x', 'github_reserved'],
  ['F30-AC88', 'https://github.com/kfly8/slide.git', 'github_name'],
])(
  '%s: Given %s, When it is checked through checkCommunityLink, Then the reason is %s',
  (_, url, reason) => {
    expect(checkCommunityLink(url)).toEqual({ ok: false, reason })
  },
)

test('F30-AC17: Given nine sites and two repositories, When the list is checked, Then it is refused as too many', () => {
  const sites = Array.from(
    { length: 9 },
    (_, i) => `https://group${i}.example/`,
  )
  expect(
    checkCommunityLinks([
      ...sites,
      repository,
      'https://github.com/kfly8/other',
    ]),
  ).toMatchObject({ ok: false, list: 'too_many' })
})
