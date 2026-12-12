import { describe, expect, test } from 'vitest'
import { githubRepoUrlOf } from '../links/github-repo'
import { checkGithubRepo, GITHUB_OWNER } from './github-repo-rules'
import { GITHUB_RESERVED_OWNERS } from './github-reserved-owners'

const host = 'https://github.com'

describe('F30-AC84: allowed repositories', () => {
  test.each([
    host + '/kfly8/slide',
    'https://www.github.com/kfly8/slide/',
    host + '/a/b',
    host + '/' + 'a'.repeat(39) + '/x',
    host + '/my-org/x',
    host + '/a/' + 'r'.repeat(100),
    host + '/kfly8/my_repo.js-x',
    host + '/kfly8/...',
  ])(
    'F30-AC84: Given %s, When checked, Then the repository is accepted',
    (input) => {
      expect(checkGithubRepo(new URL(input))).toEqual({
        ok: true,
        url: githubRepoUrlOf(input),
      })
    },
  )
})

describe('F30-AC85: canonical repository address', () => {
  test.each([host + '/KFLY8/Slide/?tab=x#y'])(
    'F30-AC85: Given %s, When accepted, Then its address matches the lowercase related link',
    (input) => {
      const url = githubRepoUrlOf(input)
      expect(url).toBe(host + '/kfly8/slide')
      expect(checkGithubRepo(new URL(input))).toEqual({ ok: true, url })
    },
  )
})

describe('F30-AC86: github_not_repo', () => {
  test.each([
    '/',
    '/kfly8',
    '/kfly8/',
    '/kfly8/slide/issues/1',
    '/kfly8/slide/tree/main',
    '//slide',
    '/kfly8/..',
    '/kfly8/.',
    '/kfly8/%2e%2e',
    '/kfly8//',
  ])(
    'F30-AC86: Given %s, When checked, Then the reason is github_not_repo',
    (path) => {
      expect(checkGithubRepo(new URL(host + path))).toEqual({
        ok: false,
        reason: 'github_not_repo',
      })
    },
  )
})

describe('F30-AC87: github_reserved', () => {
  test.each([
    '/orgs/x',
    '/orgs',
    '/Orgs/x',
    '/orgs/x/repositories',
    '/features/copilot',
    '/topics/perl',
    '/sponsors/kfly8',
    '/marketplace/actions/x',
    '/settings/profile',
    '/orgs/x.git',
  ])(
    'F30-AC87: Given %s, When checked, Then the reason is github_reserved',
    (path) => {
      expect(checkGithubRepo(new URL(host + path))).toEqual({
        ok: false,
        reason: 'github_reserved',
      })
    },
  )
})

describe('F30-AC88: github_name', () => {
  test.each([
    '/-kfly8/slide',
    '/kfly8-/slide',
    '/kf_ly8/slide',
    '/kfly.8/slide',
    '/kfly8/.git',
    '/kfly8/.GIT',
    '/kfly8/slide.git',
    '/kfly8/sl%20ide',
    '/kfly8/スライド',
    '/kfly8/sl+ide',
    '/' + 'a'.repeat(40) + '/x',
    '/a/' + 'r'.repeat(101),
  ])(
    'F30-AC88: Given %s, When checked, Then the reason is github_name',
    (path) => {
      expect(checkGithubRepo(new URL(host + path))).toEqual({
        ok: false,
        reason: 'github_name',
      })
    },
  )
  test.each(['/kfly8/slide.gitx'])(
    'F30-AC88: Given %s, When .git is inside the name, Then it is accepted',
    (path) => {
      expect(checkGithubRepo(new URL(host + path))).toEqual({
        ok: true,
        url: host + path,
      })
    },
  )
})

describe('F30-AC87: reserved owner list', () => {
  test('F30-AC87: Given the list, When inspected, Then it has 302 distinct lowercase owner names', () => {
    expect(GITHUB_RESERVED_OWNERS.size).toBe(302)
    for (const owner of GITHUB_RESERVED_OWNERS) {
      expect(owner).toBe(owner.toLowerCase())
      expect(owner).toMatch(GITHUB_OWNER)
    }
  })
  test.each([
    'orgs',
    'topics',
    'sponsors',
    'features',
    'marketplace',
    'settings',
  ])('F30-AC87: Given %s, When looked up, Then it is reserved', (owner) => {
    expect(GITHUB_RESERVED_OWNERS.has(owner)).toBe(true)
  })
  test.each(['kfly8', 'hono', 'piconic-ai'])(
    'F30-AC87: Given %s, When looked up, Then it is available',
    (owner) => {
      expect(GITHUB_RESERVED_OWNERS.has(owner)).toBe(false)
    },
  )
})
