import { expect, test } from 'vitest'
import { SETTINGS_PATHS } from '../site/settings-list'
import { landingOf } from './landing'

test('Given the settings destination, When sign-in chooses a landing, Then it returns to settings', () => {
  expect(landingOf('settings')).toBe('/settings')
})

test.each(Object.values(SETTINGS_PATHS))(
  'F03-AC255: Given the page %s of the settings, When sign-in chooses a landing, Then it returns to that page',
  (path) => {
    expect(landingOf(path)).toBe(path)
  },
)

test('F22-AC10: Given the top page or the page to upload as the destination, When sign-in chooses a landing, Then it returns there, and with the token of a kept file to the page that receives it', () => {
  expect(landingOf('top')).toBe('/')
  expect(landingOf('top', '9d0b6a51-7c1e-4f55-8a43-5e2f1b7c9a10')).toBe(
    '/upload?drop=9d0b6a51-7c1e-4f55-8a43-5e2f1b7c9a10',
  )
  expect(landingOf('top', '//evil.example')).toBe('/')
  expect(landingOf('upload')).toBe('/upload')
  expect(landingOf('upload', '9d0b6a51-7c1e-4f55-8a43-5e2f1b7c9a10')).toBe(
    '/upload?drop=9d0b6a51-7c1e-4f55-8a43-5e2f1b7c9a10',
  )
  // The token belongs to the page a file waits on.
  expect(landingOf('settings', '9d0b6a51-7c1e-4f55-8a43-5e2f1b7c9a10')).toBe(
    '/settings',
  )
})

test.each(['/', 'Top', 'top/', '//evil.example', 'https://evil.example/'])(
  'Given %j, which only looks like the top page, When sign-in chooses a landing, Then it falls back to slides',
  (to) => {
    expect(landingOf(to)).toBe('/my/slides')
  },
)

test('F21-AC1: Given a canonical profile path, When sign-in chooses a landing, Then it returns to the author’s profile', () => {
  expect(landingOf('/@owner')).toBe('/@owner')
})

test('F46-AC19: Given an external report destination, When sign-in finishes, Then the reader can resume the form', () => {
  expect(landingOf('/reports/external/123')).toBe('/reports/external/123')
})

test.each(['/@owner/talk', '/@owner/talk/1', '/@owner/talk/9999'])(
  'F17-AC18: Given the share path %s, When sign-in chooses a landing, Then it returns to that slide',
  (path) => {
    expect(landingOf(path)).toBe(path)
  },
)

test.each([
  undefined,
  '',
  'slides',
  '/settings',
  '/settings/',
  '/settings/nothing',
  '/settings/profile/',
  '/reports/new',
  '/reports/external/3?to=other',
  '/@Owner',
  '/%40owner',
  '/@owner/',
  '/@owner/talk/0',
  '/@owner/talk/10000',
  '/@owner/talk/01',
  '/@owner/talk/',
  '/@Owner/Talk',
  '/@owner/talk?next=elsewhere',
  '/@owner/talk#page',
  'https://example.com/@owner/talk',
  '//example.com/@owner/talk',
  '\\example.com\\@owner\\talk',
  '/\\example.com/@owner/talk',
  '/@owner/talk\\elsewhere',
  '/%40owner/talk',
  '/@owner/t%61lk',
  '/@owner%2ftalk/other',
  '/%2fexample.com/@owner/talk',
  '/@owner/%2e%2e',
  '/@owner/%252e%252e',
  '/@owner/talk%00',
  '/@owner/%',
])(
  'F17-AC18: Given disallowed destination %j, When sign-in chooses a landing, Then it falls back to slides',
  (path) => {
    expect(landingOf(path)).toBe('/my/slides')
  },
)

test('Given a sign-in an agent’s connection started, When sign-in chooses a landing, Then it returns to the authorization page', () => {
  expect(landingOf('agent')).toBe('/oauth/authorize')
})

test('F48-AC9: Given a reader signing in from Notes, when sign-in finishes, then they return to their list', () => {
  expect(landingOf('/my/sticky-notes')).toBe('/my/sticky-notes')
})

test('F54-AC1: Given a reader signing in from their activity, When sign-in finishes, Then they return to it', () => {
  expect(landingOf('/my/activity')).toBe('/my/activity')
})
