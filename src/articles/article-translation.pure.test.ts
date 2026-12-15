import { expect, test } from 'vitest'
import { articleTranslation } from './article-translation'
import { renderArticle } from './markdown'

const caps = {
  maxSentences: 200,
  maxSentenceChars: 2000,
  maxTotalChars: 10000,
}
const published = (html: string) => ({ html, status: 'published' as const })
const pieces = (html: string, limits = caps) =>
  articleTranslation(published(html), 'en', limits)

test('F50-AC105 F50-AC106: Given unpublished changes, When collecting a published article, Then only the public text is eligible', () => {
  const article = { ...published('<p>公開中</p>'), draftBody: '未反映' }
  expect(articleTranslation(article, 'en', caps)).toEqual([
    { text: '公開中', start: 3, end: 6 },
  ])
})

test('F50-AC106 F50-AC121: Given a draft or a viewer without permission, When checking eligibility, Then the body is never read', () => {
  const article = (status: 'published' | 'draft') => ({
    status,
    get html(): string {
      throw new Error('Private text was read')
    },
  })
  expect(articleTranslation(article('draft'), 'en', caps)).toBeNull()
  expect(articleTranslation(article('published'), 'en', null)).toBeNull()
})

test('F50-AC107 F50-AC108: Given nested exclusions and a formatted link, When collecting text, Then only visible labels and prose remain in order', () => {
  const html = [
    '<pre>例<code>https://example.org/秘密</code></pre><code>式</code>',
    '<div class="box article-embed"><a>画像</a><p>説明</p></div>',
    '<a data-article-jump="3"><strong>移動</strong></a>',
    '<p translate="NO"><em translate="yes">保持</em></p>',
    '<img alt="画像"><a href="/秘密">次の <strong>章</strong></a>',
    '<table><tr><td>表</td></tr></table>',
  ].join('')
  expect(pieces(html)?.map((piece) => piece.text)).toEqual(['次の', '章', '表'])
})

test('F50-AC107 F50-AC108: Given rendered Markdown, When reading a link beside a URL, Then the URL and destination are left intact', () => {
  const html = renderArticle(
    '[星と **月**](https://example.org/秘密) https://example.org/空',
    { origin: 'https://example.org', embeds: new Map(), lang: 'en' },
  )
  expect(pieces(html)?.map(({ text }) => text)).toEqual(['星と', '月'])
})

test('F50-AC107 F50-AC115: Given inline URLs and encoded markup, When locating text, Then ranges preserve whitespace, URLs and literal tags', () => {
  const html =
    '<p>　星&#x1f31f; &amp; 月\t https://example.org/道?a=1&amp;b=2 、次に\n' +
    'mailto:a@example.org &lt;例&gt;&nbsp;</p>'
  const found = pieces(html)
  expect(found?.map((piece) => piece.text)).toEqual([
    '星🌟 & 月',
    '、次に',
    '<例>',
  ])
  expect(found?.map(({ start, end }) => html.slice(start, end))).toEqual([
    '星&#x1f31f; &amp; 月',
    '、次に',
    '&lt;例&gt;',
  ])
})

test.each(['', ' \n　', '😀', '<p>English</p>', 'https://example.org/道'])(
  'F50-AC105 F50-AC109: Given %j, When no translation is needed, Then no batch is available on approach',
  (html) => expect(pieces(html)).toBeNull(),
)

test('F50-AC105: Given an English article, When reading in Japanese, Then the raw English text is retained', () => {
  const article = published('<p>  A   star  </p>')
  expect(articleTranslation(article, 'ja', caps)?.[0].text).toBe('A   star')
})

test.each([
  ['code points', '星' + '😀'.repeat(999), '月'],
  ['pieces', '<p>星</p>'.repeat(40), '<p>月</p>'],
])(
  'F50-AC105 F50-AC109 F50-AC110: Given a full batch of %s, When one more is added, Then the original pieces and the extra piece remain in order',
  (_, full, extra) => {
    const first = pieces(full)
    expect(first).not.toBeNull()
    expect(pieces(full + extra)?.map(({ text }) => text)).toEqual([
      ...first!.map(({ text }) => text),
      '月',
    ])
  },
)

test.each([
  ['maxSentences', '<p>星</p><p>月</p>', 1, ['星', '月']],
  ['maxSentenceChars', '星  月', 3, ['星', '月']],
  ['maxTotalChars', '<p>星</p><p>月</p>', 1, ['星', '月']],
  ['maxSentenceChars', '月星\u0344', 3, ['月', '星\u0344']],
  ['maxSentenceChars', '星\u0344月', 2, ['月']],
  ['maxTotalChars', '星\u0344月', 2, ['月']],
] as const)(
  'F50-AC109 F50-AC110: Given a reduced %s cap, When %s exceeds it before or after normalization, Then eligible pieces retain their original ranges',
  (key, html, limit, expected) => {
    expect(pieces(html)).not.toBeNull()
    const found = pieces(html, { ...caps, [key]: limit })
    expect(found?.map(({ text }) => text)).toEqual(expected)
    expect(found?.map(({ start, end }) => html.slice(start, end))).toEqual(
      expected,
    )
  },
)
