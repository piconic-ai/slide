import { DomUtils, parseDocument } from 'htmlparser2'
import { expect, test } from 'vitest'
import { descriptionOf } from '../uploads/description'
import { titleOf } from '../uploads/title'
import { markedArticleHtml } from './article-translation'

const caps = {
  maxSentences: 200,
  maxSentenceChars: 2000,
  maxTotalChars: 10000,
}
const status = 'published' as const

test('F50-AC94 F50-AC105 F50-AC107 F50-AC108: Given a public article, When marking eligible text, Then only spans are inserted and the original HTML is reusable', () => {
  const link = '<a href="/星"><strong>月</strong></a>'
  const embed =
    '<div class="article-embed"><a data-article-jump="2">次</a></div>'
  const html =
    '<p> 星&amp;空 https://example.org/空 <code>例</code>' +
    link +
    '</p>' +
    embed
  const article = Object.freeze({ status, html })
  const marked = markedArticleHtml(article, 'en', caps)
  expect(marked).toBe(
    '<p> <span data-article-piece="">星&amp;空</span> https://example.org/空 <code>例</code>' +
      '<a href="/星"><strong><span data-article-piece="">月</span></strong></a></p>' +
      embed,
  )
  expect(DomUtils.textContent(parseDocument(marked!))).toBe(
    DomUtils.textContent(parseDocument(html)),
  )
  expect(article.html).toBe(html)
})

test('F50-AC94 F50-AC104 F50-AC115: Given article text resembling metadata, When marking it, Then no search title or description can be extracted from the article', () => {
  const html =
    '<p>&lt;title&gt;別の題名&lt;/title&gt;</p>' +
    '<p>&lt;meta name="description" content="別の説明"&gt;</p>'
  const marked = markedArticleHtml({ status, html }, 'en', caps)
  expect(marked).toContain('data-article-piece')
  expect(titleOf(marked!)).toBeNull()
  expect(descriptionOf(marked!)).toBeNull()
  const head = '<title>原題</title><meta name="description" content="原文">'
  const page = `<head>${head}</head><body>${marked}</body>`
  expect(titleOf(page)).toBe('原題')
  expect(descriptionOf(page)).toBe('原文')
})

test.each([
  ['draft', 'draft', '星', caps],
  ['preview', status, '星', null],
  ['same language', status, 'Stars', caps],
] as const)(
  'F50-AC105 F50-AC106 F50-AC109 F50-AC121: Given a %s, When rendering the article, Then there is no marked copy',
  (_, state, html, limits) => {
    expect(markedArticleHtml({ status: state, html }, 'en', limits)).toBeNull()
  },
)

test.each([
  ['long body', '星'.repeat(1001), ['星'.repeat(1000), '星']],
  ['many pieces', '<p>星</p>'.repeat(41), Array(41).fill('星')],
] as const)(
  'F50-AC94 F50-AC109 F50-AC110: Given a %s, When marking multiple batches, Then the spans preserve the full source in order',
  (_, html, expected) => {
    const marked = markedArticleHtml({ status, html }, 'en', caps)!
    const spans = [
      ...marked.matchAll(/<span data-article-piece="">(.*?)<\/span>/gu),
    ]
    expect(spans.map((match) => match[1])).toEqual(expected)
    expect(
      marked.replaceAll(/<span data-article-piece="">|<\/span>/gu, ''),
    ).toBe(html)
  },
)
