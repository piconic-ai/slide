import { expect, test } from 'vitest'
import { deckHtml } from './deck-html'
import { SLIDES } from './slides'

const rulesOf = (html: string) =>
  /<style>(.*?)<\/style>/s
    .exec(html)![1]!
    .split('}')
    .map((rule) => rule.trim())
    .filter(Boolean)

test('PRV-AC11: Given the slides of the sample, When a window has another shape than 16:9, Then only the page is as large as fits in it, and all that is on the page keeps its place there', () => {
  for (const slide of SLIDES) {
    const rules = rulesOf(deckHtml({ lang: 'ja', ...slide, sources: [] }))
    const byTheWindow = rules.filter((rule) =>
      /\d[sld]?v(?:w|h|min|max)\b/.test(rule),
    )
    expect(
      byTheWindow.map((rule) => rule.split('{')[0]),
      slide.slug,
    ).toEqual(['body', 'main'])
    expect(
      rules.find((rule) => rule.startsWith('main{')),
      slide.slug,
    ).toBe(
      'main{width:min(100vw,100vh*16/9);aspect-ratio:16/9;container-type:size',
    )
  }
})
