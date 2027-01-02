/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { LinkIcon } from '@/components/LinkIcon'
import { XPostFrame } from '@/components/XPostFrame'
import { withoutBfMarks } from '../site/test-bf-marks'
import { xPostId } from '../share/x-post'
import { NO_WORDS } from '../translations/shown-words'
import { linkPageBody } from './link-page'

test.each([
  [
    'video',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="3"></rect><path d="M8.5 7.5v5l4-2.5z"></path></svg>',
  ],
  [
    'article',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5h6.5L15 6v11.5H5z"></path><path d="M11 2.5V6.5h4"></path><path d="M7.5 10h5M7.5 13h5"></path></svg>',
  ],
  [
    'event',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12.5" rx="2"></rect><path d="M3 8.5h14M7 2.5v4M13 2.5v4"></path></svg>',
  ],
  [
    'other',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.8-.8"></path></svg>',
  ],
] as const)(
  'Given %s, when rendered, then its decorative icon is preserved',
  (kind, expected) => {
    expect(withoutBfMarks(String(<LinkIcon kind={kind} />))).toBe(expected)
  },
)

test.each([
  [
    'https://x.com/a/status/1?x=&<"',
    'ja',
    '<iframe class="x-post" data-viewer-post="1" title="X の投稿" data-viewer-post-src="https://platform.twitter.com/embed/Tweet.html?id=1&amp;lang=ja&amp;dnt=true" height="1" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>',
  ],
  [
    'https://x.com/a/status/99999999999999999999',
    'en',
    '<iframe class="x-post" data-viewer-post="99999999999999999999" title="Post on X" data-viewer-post-src="https://platform.twitter.com/embed/Tweet.html?id=99999999999999999999&amp;lang=en&amp;dnt=true" height="1" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>',
  ],
  ['', 'en', ''],
  ['<&"', 'ja', ''],
] as const)(
  'Given URL "%s" in %s, when rendered, then only a recognized post has a frame',
  (href, lang, expected) => {
    const postId = xPostId(href)
    expect(
      postId === null
        ? ''
        : withoutBfMarks(String(<XPostFrame postId={postId} lang={lang} />)),
    ).toBe(expected)
  },
)

test('F50-AC312: Given a reader of English who may add slides for one community, and then for two, When the buttons are drawn, Then only the second time they name the communities, by names that the page can turn to their own', () => {
  const words = { ...NO_WORDS, name: new Map([['しもきた', 'Shimokita']]) }
  const community = (id: number, name: string) => ({
    id,
    name,
    meetingUrl: 'https://meetup.example/1',
    fromGathered: false,
  })
  const buttons = (...addTo: ReturnType<typeof community>[]) => {
    const page = linkPageBody(
      {
        words,
        path: '/link/meetup.example/1',
        event: {
          id: null,
          service: 'web',
          ref: 'https://meetup.example/1',
          host: 'meetup.example',
          url: 'https://meetup.example/1',
          name: 'Meetup',
          firstTitle: null,
        },
        source: 'https://meetup.example/1',
        externalTalks: [],
        talks: [],
        linkHosts: new Set(),
        community: null,
        addTo,
      },
      'en',
    )
    return [
      ...String(page).matchAll(
        /<span(?: data-own-words="([^"]*)")?>(Add[^<]*)</g,
      ),
    ].map(([, own, label]) => [label?.trim(), own])
  }
  const shimokita = community(1, 'しもきた')
  expect(buttons(shimokita)).toEqual([['Add a slide', undefined]])
  expect(buttons(shimokita, community(2, 'Kobe'))).toEqual([
    ['Add a slide (Shimokita)', 'Add a slide (しもきた)'],
    ['Add a slide (Kobe)', undefined],
  ])
})
