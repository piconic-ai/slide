import { expect, test } from 'vitest'
import { ciScope } from './ci-scope.mjs'

test.each([
  'docs/dev/architecture.md',
  'docs/story-mapping.canvas',
  '.agents/skills/dev-loop/SKILL.md',
  'README.md',
])('Given only the document %s changed, Then nothing is needed', (path) => {
  expect(ciScope([path])).toEqual({ code: false, engines: false })
})

test.each([
  'docs/dev/er-diagram.md',
  'docs/dev/deploy.md',
  'docs/dev/picture.png',
  'src/articles/store.ts',
  'src/articles/notes.md',
  'src/share/viewer.tsx',
  'src/share/viewer.browser.test.ts',
  'src/offline/日本語.ts',
  'src/test-platform.ts',
  'components/ViewerNotes.tsx',
  'public/tokens.css',
  'migrations/0001_a.sql',
  'scripts/upload.mjs',
  '.oxlintrc.jsonc',
  '.github/workflows/tagpr.yml',
])('Given %s changed, Then the tests run, on Chromium only', (path) => {
  expect(ciScope([path])).toEqual({ code: true, engines: false })
})

test.each([
  'package.json',
  'pnpm-lock.yaml',
  'vitest.config.ts',
  'vite.offline.config.ts',
  '.github/workflows/ci.yml',
  'scripts/ci-scope.mjs',
  'scripts/prefer-fast-mirror.sh',
  'scripts/quarantine.mjs',
  'src/test-open-browser.ts',
])('Given %s changed, Then Firefox and WebKit run as well', (path) => {
  expect(ciScope([path])).toEqual({ code: true, engines: true })
})

test('Given the pull request of a release, which changes the changelog alone, Then Firefox and WebKit run', () => {
  expect(ciScope(['CHANGELOG.md'])).toEqual({ code: false, engines: true })
})

test('Given a viewer file and a dependency changed, Then the dependency decides', () => {
  expect(ciScope(['src/share/viewer.tsx', 'pnpm-lock.yaml'])).toEqual({
    code: true,
    engines: true,
  })
})

test('Given no changed path, Then it refuses rather than skip every check', () => {
  expect(() => ciScope([])).toThrow(RangeError)
})
