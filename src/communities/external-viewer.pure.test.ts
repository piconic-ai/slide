import { expect, test } from 'vitest'
import { speakerDeckDocument } from './external-viewer'

test('F46-AC14: Given a Speaker Deck document, When preparing oEmbed, Then the provider gets a canonical HTTPS address', () => {
  expect(
    speakerDeckDocument('http://www.speakerdeck.com/author/talk/?slide=2#page'),
  ).toBe('https://speakerdeck.com/author/talk/?slide=2')
})

test.each([
  'https://speakerdeck.com',
  'https://speakerdeck.com/author',
  'https://speakerdeck.com/player/0123456789abcdef0123456789abcdef',
  'https://speakerdeck.com/author/talk/edit',
  'https://speakerdeck.com.example.org/author/talk',
  'https://name@speakerdeck.com/author/talk',
  'https://speakerdeck.com:8000/author/talk',
  'ftp://speakerdeck.com/author/talk',
  '',
])(
  'F46-AC14: Given %s, When choosing a Speaker Deck document, Then it is not sent to the provider',
  (url) => {
    expect(speakerDeckDocument(url)).toBeNull()
  },
)
