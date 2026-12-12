import { describe, expect, test } from 'vitest'
import { githubRepoUrlOf } from './github-repo'

const canonical = 'https://github.com/kfly8/slide'

describe('F30-AC85: repository URL spelling', () => {
  test.each([
    'https://github.com/kfly8/slide',
    'http://github.com/kfly8/slide',
    'https://www.github.com/kfly8/slide',
    'https://github.com/kfly8/slide/',
    'https://github.com/KFly8/Slide',
    'https://GitHub.COM/kfly8/slide',
    'https://github.com/kfly8/slide?tab=readme-ov-file',
    'https://github.com/kfly8/slide#readme',
    'https://github.com/kfly8/slide/?tab=x#y?z',
    'https://github.com./kfly8/slide',
    'https://github.com:443/kfly8/slide',
  ])(
    'F30-AC85: Given %s, When normalized, Then it names the same repository',
    (input) => {
      expect(githubRepoUrlOf(input)).toBe(canonical)
    },
  )
  test.each([
    [
      'https://github.com/kfly8/slide.git',
      'https://github.com/kfly8/slide.git',
    ],
    ['https://github.com/orgs/x', 'https://github.com/orgs/x'],
    [
      'https://github.com/kfly8/%E3%82%B9',
      'https://github.com/kfly8/%e3%82%b9',
    ],
  ])(
    'F30-AC85: Given %s, When normalized, Then the name is preserved in lowercase',
    (input, expected) => {
      expect(githubRepoUrlOf(input)).toBe(expected)
    },
  )
})

describe('F30-AC90: exact repository matches', () => {
  test.each([
    'https://github.com/kfly8/slide/issues/1',
    'https://github.com/kfly8/slide/tree/main',
    'https://github.com/kfly8/slide/releases',
    'https://github.com/kfly8',
    'https://github.com/',
    'https://github.com',
    'https://github.com//slide',
    'https://github.com/kfly8//',
    'https://github.com/kfly8/slide//',
    'https://github.com:8443/kfly8/slide',
    'https://user@github.com/kfly8/slide',
    'https://u:p@github.com/kfly8/slide',
    'https://www.www.github.com/kfly8/slide',
    'https://github.com.evil.example/kfly8/slide',
    'https://notgithub.com/kfly8/slide',
    'https://gist.github.com/kfly8/abc',
    'https://api.github.com/repos/kfly8/slide',
    'ftp://github.com/kfly8/slide',
    'javascript:alert(1)',
    '',
    'not a url',
  ])(
    'F30-AC90: Given %j, When normalized, Then it has no repository URL',
    (input) => {
      expect(githubRepoUrlOf(input)).toBeNull()
    },
  )
  test.each([[canonical + '-other', canonical]])(
    'F30-AC90: Given %s, When compared with its prefix, Then the URLs differ',
    (input, prefix) => {
      expect(githubRepoUrlOf(input)).not.toBe(githubRepoUrlOf(prefix))
    },
  )
})
