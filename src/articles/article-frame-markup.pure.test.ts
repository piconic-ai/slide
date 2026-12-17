import { expect, test } from 'vitest'
import {
  hasArticleFrames,
  onlyAllowed,
  renderArticle,
  type Embed,
} from './markdown'

const origin = 'https://slide.example'
const frameOrigin = 'https://d-version.content.example:8443'
const url = origin + '/@owner/talk/'
const own: Embed = { kind: 'own-frame', frameOrigin }
const render = (body: string, page = 3, embed: Embed = own) =>
  renderArticle(body, {
    lang: 'en',
    origin,
    embeds: new Map([[`owner/talk/${page}`, embed]]),
  })

test('F26-AC12, F26-AC122, F50-AC209: Given raw HTML and repeated own URLs, When rendered, Then only verified boxes and links remain active', () => {
  const fake =
    '<div data-article-frame="https://evil.example" data-article-frame-page="3"><iframe></iframe></div>'
  for (const body of ['', fake, 'data-article-frame data-article-frame-page']) {
    expect(hasArticleFrames(render(body))).toBe(false)
  }
  const html = render([fake, url + 3, url + 3].join('\n\n'))
  expect(onlyAllowed(html)).toBe(true)
  expect(onlyAllowed(fake)).toBe(false)
  expect(onlyAllowed('<iframe></iframe>')).toBe(false)
  expect(hasArticleFrames('<div data-article-frame="https://d.example">')).toBe(
    false,
  )
  expect(onlyAllowed('<div data-article-frame-src="x"></div>')).toBe(false)
  expect(html).not.toMatch(/<iframe|<img/)
  expect(html.match(/<div data-article-frame="/g)).toHaveLength(2)
  expect(html).toContain(
    `<div data-article-frame="${frameOrigin}" data-article-frame-page="3"><a class="article-embed-link" href="/@owner/talk/3" aria-label="Move the slides to page 3" data-article-jump="3"><span class="article-embed-print-url">${origin}/@owner/talk/3</span></a></div><p class="article-embed-caption">Page 3 · press to move the slides to it</p>`,
  )
})

test.each(['0', '1', '9999', '10000', '007', '1.5'])(
  'F26-AC122: Given page %s, When rendered, Then only valid pages get a canonical frame number',
  (segment) => {
    const page = Number(segment)
    const html = render(url + segment, page)
    const valid = ['1', '9999', '007'].includes(segment)
    expect(hasArticleFrames(html)).toBe(valid)
    if (valid) expect(html).toContain(`data-article-frame-page="${page}"`)
    else expect(html).not.toContain('<div data-article-frame')
  },
)

test('F50-AC209, F50-AC235: Given another deck, When rendered in English, Then the original image links to that deck without a frame', () => {
  const html = render(url + 3, 3, {
    kind: 'other',
    author: 'Owner',
    title: 'Talk',
    imageUrl: '/covers/other/3.jpg',
  })
  expect(hasArticleFrames(html)).toBe(false)
  expect(html).toContain('href="/@owner/talk/3"')
  expect(html).toContain('src="/covers/other/3.jpg"')
  expect(html).not.toContain('data-article-jump')
})
