import { expect, test } from 'vitest'
import { xPostId, relatedFrameSources, X_POST_ORIGIN } from './x-post'

test('individual X and Twitter permalinks produce only their numeric post ID', () => {
  for (const href of [
    'https://x.com/Author/status/20?s=46',
    'https://mobile.twitter.com/Author/status/20/',
    'https://twitter.com/i/web/status/20',
  ])
    expect(xPostId(href)).toBe('20')
  for (const href of [
    'https://x.com/Author',
    'https://x.com.evil.example/Author/status/20',
    'https://user@x.com/Author/status/20',
    'https://x.com:8443/Author/status/20',
    'https://x.com/Author/status/no',
    'https://x.com/Author/status/20/extra',
    'file://x.com/Author/status/20',
    '',
  ])
    expect(xPostId(href)).toBeNull()
  expect(relatedFrameSources('', [])).toBe("'none'")
  expect(relatedFrameSources("'self'", ['https://x.com/Author'])).toBe("'self'")
  expect(relatedFrameSources('', ['https://x.com/Author/status/20'])).toBe(
    X_POST_ORIGIN,
  )
})
