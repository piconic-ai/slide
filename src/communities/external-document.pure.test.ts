import { expect, test } from 'vitest'
import { externalDocumentKey, externalDocumentPath } from './external-document'
import { normalizedUrlOf } from '../links/normalize'

test.each([
  'https://www.www.example.org/talk',
  'http://slides.example:443/talk',
  'https://speakerdeck.com/kfly8/perlnosheng-kinokori-yapc-fukuoka-2025',
  'https://slides.example/a%2Fb?version=3&lang=en',
  'http://www.slides.example/talk/?utm_source=post#1',
])(
  'F46-AC44: opening the viewer path of %s identifies its stored source',
  (source) => {
    const path = externalDocumentPath(source)
    expect(path).toMatch(/^\/view\/[^/]/)
    expect(externalDocumentKey(path.slice('/view/'.length))).toBe(
      normalizedUrlOf(source),
    )
  },
)

test.each(['', '/host', 'user@host.example/slides', '?q=1'])(
  'an invalid viewer suffix %s identifies no source',
  (rest) => {
    expect(externalDocumentKey(rest)).toBeNull()
  },
)
