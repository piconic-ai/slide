import { expect, test } from 'vitest'
import { canShareHome, homeCacheKey } from './home-cache'

const origin = 'https://slide.example'
test.each([
  ['/', 'GET', '', true],
  ['/', 'HEAD', 'language=en', true],
  ['/', 'GET', 'language=ja', true],
  ['/', 'GET', 'language=en; language=ja', false],
  ['/', 'GET', 'language=en; session=reader', false],
  ['/', 'GET', 'language=ja=x', false],
  ['/', 'GET', 'language=other', false],
  ['/', 'POST', '', false],
  ['/?lang=en', 'GET', '', false],
  ['/help', 'GET', '', false],
  ['https://author.example/', 'GET', '', false],
] as const)(
  'Given %s %s and cookie %j, then shared eligibility is %s',
  (path, method, cookie, eligible) => {
    expect(
      canShareHome(
        new Request(new URL(path, origin), {
          method,
          headers: { Cookie: cookie },
        }),
        origin,
      ),
    ).toBe(eligible)
  },
)

test('Given an authorized request, when its cookie is empty, then it still bypasses the anonymous cache', () => {
  expect(
    canShareHome(
      new Request(origin, { headers: { Authorization: '' } }),
      origin,
    ),
  ).toBe(false)
})

test('Given build, language and generation, when forming the internal URL, then each pin occupies a separate path segment', () => {
  expect(homeCacheKey(origin, 'build/one', 'en', '1-abc').href).toBe(
    origin + '/_home/shared/build%2Fone/en/1-abc',
  )
})
