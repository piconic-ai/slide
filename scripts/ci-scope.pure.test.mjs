import { expect, test } from 'vitest'
import { ciScope } from './ci-scope.mjs'

test.each([
  'docs/dev/architecture.md',
  'docs/story-mapping.canvas',
  '.agents/skills/dev-loop/SKILL.md',
  'README.md',
])('Given only the document %s changed, Then nothing is needed', (path) => {
  expect(ciScope([path])).toEqual({ code: false, viewer: false })
})

test.each([
  'docs/dev/er-diagram.md',
  'docs/dev/deploy.md',
  'docs/dev/picture.png',
  'src/articles/store.ts',
  'src/articles/notes.md',
  'src/communities/community-page.tsx',
  'src/profile/profile-page.tsx',
  'src/routes/settings/index.get.ts',
  'src/shared/x.ts',
  'migrations/0001_a.sql',
  '.github/workflows/tagpr.yml',
])('Given %s changed, Then the tests run, on Chromium only', (path) => {
  expect(ciScope([path])).toEqual({ code: true, viewer: false })
})

test.each([
  'src/share/viewer.tsx',
  'src/offline/日本語.ts',
  'src/communities/external-viewer.ts',
  'src/articles/viewer-article.tsx',
  'src/articles/article-page-navigation-client.ts',
  'src/profile/picture-client.ts',
  'src/profile/fixtures/photo.webp',
  'src/routes/[...rest].get.ts',
  'src/routes/api/sticky-notes/[handle]/[slug].get.ts',
  'src/test-open-browser.ts',
  'components/ViewerNotes.tsx',
  'components/ui/button/index.tsx',
  'public/tokens.css',
  'package.json',
  'pnpm-lock.yaml',
  'vite.offline.config.ts',
  '.github/workflows/ci.yml',
  'scripts/ci-scope.mjs',
  'scripts/prefer-fast-mirror.sh',
])('Given %s changed, Then Firefox and WebKit run as well', (path) => {
  expect(ciScope([path])).toEqual({ code: true, viewer: true })
})

test('Given a document and one viewer file changed, Then the one file decides', () => {
  expect(ciScope(['README.md', 'src/share/viewer.tsx'])).toEqual({
    code: true,
    viewer: true,
  })
})

test('Given no changed path, Then it refuses rather than skip every check', () => {
  expect(() => ciScope([])).toThrow(RangeError)
})
