import { expect, test } from 'vitest'
import { renderArticle, type Embed } from './markdown'

const origin = 'https://slide.example'
const imageUrl = '/covers/version/3.jpg'
const cases = [
  {
    id: 'F26-AC122',
    embed: { kind: 'own-frame', frameOrigin: 'https://d.example' },
    caption: 'Page 3 · press to move the slides to it',
    jump: true,
  },
  {
    id: 'F26-AC124',
    embed: { kind: 'own', imageUrl },
    caption: 'Page 3 · press to move the slides to it',
    jump: true,
  },
  {
    id: 'F26-AC122',
    embed: { kind: 'other', imageUrl, title: 'Other', author: 'Alice' },
    caption: '“Other” by Alice, page 3',
    jump: false,
  },
] satisfies { id: string; embed: Embed; caption: string; jump: boolean }[]

test.each(cases)(
  '$id: Given an $embed.kind page, When rendered twice in an article, Then both links keep the page and caption with the correct jump behavior',
  ({ embed, caption, jump }) => {
    const url = origin + '/@alice/talk/3'
    const html = renderArticle([url, url].join('\n\n'), {
      origin,
      embeds: new Map([['alice/talk/3', embed]]),
      lang: 'en',
    })
    for (const part of [
      embed.kind === 'own-frame'
        ? 'data-article-frame="https://d.example" data-article-frame-page="3"'
        : `<img data-cover src="${imageUrl}"`,
      'href="/@alice/talk/3"',
      caption,
    ])
      expect(html.split(part).length - 1).toBe(2)
    const jumps = html.match(/data-article-jump="3"/g) ?? []
    expect(jumps).toHaveLength(jump ? 2 : 0)
  },
)
