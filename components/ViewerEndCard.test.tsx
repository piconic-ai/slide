import { expect, test } from 'vitest'
import { ViewerEndCard } from '@/components/ViewerEndCard'
import { postPrefixes, postUrl } from '../src/share/share-links'

test.each([
  [
    'ja',
    '読了カード',
    '付箋に自分だけのメモ',
    '@alice をフォロー',
    'X に投稿',
    'Bluesky に投稿',
    ['赤', '橙', '黄', '緑', '紺'],
  ],
  [
    'en',
    'Reading card',
    'A private note for yourself',
    'Follow @alice',
    'Post to X',
    'Post to Bluesky',
    ['Red', 'Orange', 'Yellow', 'Green', 'Navy'],
  ],
] as const)(
  'F48-AC72/39/40/41: Given a %s viewer, when rendered, then its hidden named card has a memo, five swatches and named links',
  (lang, title, memo, follow, x, bluesky, colors) => {
    const url = 'https://slide.example/@alice/talk'
    const html = String(
      ViewerEndCard({
        lang,
        title: 'Talk',
        url,
        slide: '/@alice/talk',
        handle: 'alice',
        avatar: null,
        follow: true,
        endpoint: null,
      }),
    )
    expect(html).toMatch(/<div[^>]+role="dialog"[^>]+hidden/)
    expect(html).toContain(title)
    expect(html).toContain('placeholder="' + memo + '"')
    for (const label of [follow, x, bluesky])
      expect(html).toContain('aria-label="' + label + '"')
    for (const prefix of Object.values(postPrefixes('Talk')))
      expect(html).toContain(postUrl(prefix, url).replaceAll('&', '&amp;'))
    const radios = html.match(/<input[^>]+type="radio"[^>]*>/g) ?? []
    expect(radios).toHaveLength(5)
    for (const [index, radio] of radios.entries()) {
      expect(radio).toContain('aria-label="' + colors[index] + '"')
      expect(radio.includes('checked')).toBe(radio.includes('value="yellow"'))
    }
    expect(html).not.toMatch(/<h[1-6]\b|最初から読む/)
  },
)

test('Given an avatar address, when rendered, then the face image is marked so a failed load is hidden and the initial stays', () => {
  const html = String(
    ViewerEndCard({
      lang: 'ja',
      title: 'Talk',
      url: 'https://slide.example/@alice/talk',
      slide: '/@alice/talk',
      handle: 'alice',
      avatar: '/avatars/1234?v=g',
      follow: true,
      endpoint: null,
    }),
  )
  expect(html).toMatch(/<img[^>]+data-cover=""[^>]+src="\/avatars\/1234\?v=g"/)
  expect(html).toContain('>a<')
})
