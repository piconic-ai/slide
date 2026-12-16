import { expect, it } from 'vitest'
import { devVars, persistStateOf } from './dev-vars.mjs'

it.each([
  {},
  { SLIDE_DEV_MAIL_OUTBOX: '  ' },
  { PUBLIC_ORIGIN: 'invalid', SLIDE_DEV_OTHER: 'x' },
])(
  'CFC-AC6: Given no supported nonblank overrides, when reading variables, then none are returned',
  (env) => expect(devVars(env)).toEqual({}),
)

it('CFC-AC6: Given all nine overrides, when reading variables, then each value is preserved', () => {
  const expected = {
    PUBLIC_ORIGIN: 'http://localhost:8811',
    CONTENT_ORIGIN: 'https://content.example',
    BETTER_AUTH_SECRET: ' example ',
    MAIL_OUTBOX: 'local',
    LUMA_FEED_MOCK: '1',
    MAINTENANCE: '0',
    OPEN_SIGNUP: '1',
    DISCORD_WEBHOOK_URL: 'https://discord.example/webhook',
    TRANSLATION_STREAM: 'on',
  }
  const env = Object.fromEntries(
    Object.entries(expected).map(([name, value]) => [
      'SLIDE_DEV_' + name,
      value,
    ]),
  )
  expect(devVars(env)).toEqual(expected)
})

for (const name of ['PUBLIC_ORIGIN', 'CONTENT_ORIGIN']) {
  it.each([
    'https://example.org/path',
    'ftp://example.org',
    'https://example.org/',
    'invalid',
  ])(
    `CFC-AC6: Given %s for ${name}, when reading variables, then the origin is rejected`,
    (value) => {
      const key = 'SLIDE_DEV_' + name
      expect(() => devVars({ [key]: value })).toThrow(
        new Error(key + ' must be an http(s) origin without a path'),
      )
    },
  )
}

it.each([undefined, '  ', 42])(
  'CFC-AC6: Given an absent or unusable path, when selecting storage, then the plugin default is used',
  (path) => {
    expect(persistStateOf({ SLIDE_PERSIST_TO: path })).toBe(true)
  },
)

it('CFC-AC6: Given a storage path, when selecting storage, then the original path is used', () => {
  expect(persistStateOf({ SLIDE_PERSIST_TO: ' state ' })).toEqual({
    path: ' state ',
  })
})
