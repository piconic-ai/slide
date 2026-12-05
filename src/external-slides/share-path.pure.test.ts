import { expect, test } from 'vitest'
import { externalSharePath, parseExternalSharePath } from './share-path'

test.each([
  ['/@alice/slides.example/6', ''],
  ['/%40Alice/http://www.slides.example/6/', '?utm_source=x'],
  ['/@ALICE/HTTPS:/SLIDES.EXAMPLE./6', ''],
])(
  'F47-AC10, F47-AC11, F47-AC12: Given %s, When read as an author document, Then it identifies the same canonical address',
  (pathname, search) => {
    const result = parseExternalSharePath(pathname, search)
    expect(result?.handle).toBe('alice')
    expect(result?.normalized).toBe('https://slides.example/6')
    expect(externalSharePath('alice', result!.normalized)).toBe(
      '/@alice/slides.example/6',
    )
  },
)

test.each([
  '/view/slides.example/6',
  '/@alice/talk/6',
  '/@alice/following',
  '/@alice/http://localhost/a',
  '/@alice/https://name@slides.example/a',
  '/@alice//slides.example/a',
])(
  'F47-AC10: Given %s, When parsed, Then it does not name an external slide of the author',
  (path) => {
    expect(parseExternalSharePath(path, '')).toBeNull()
  },
)

test('F47-AC12: Given a canonical key whose host still starts with www, When reading it, Then the stored spelling can be matched before normalizing again', () => {
  expect(
    parseExternalSharePath('/@alice/www.example.org/a%2Fb', '?lang=en'),
  ).toMatchObject({
    exact: 'https://www.example.org/a%2Fb?lang=en',
    normalized: 'https://example.org/a%2Fb?lang=en',
  })
})
