/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { XPostFrame } from './XPostFrame'

test.each([
  [
    '1',
    'ja',
    '<iframe class="x-post" data-viewer-post="1" title="X の投稿" data-viewer-post-src="https://platform.twitter.com/embed/Tweet.html?id=1&amp;lang=ja&amp;dnt=true" height="1" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>',
  ],
  [
    '99999999999999999999',
    'en',
    '<iframe class="x-post" data-viewer-post="99999999999999999999" title="Post on X" data-viewer-post-src="https://platform.twitter.com/embed/Tweet.html?id=99999999999999999999&amp;lang=en&amp;dnt=true" height="1" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>',
  ],
  [
    '<&"',
    'ja',
    '<iframe class="x-post" data-viewer-post="&lt;&amp;&quot;" title="X の投稿" data-viewer-post-src="https://platform.twitter.com/embed/Tweet.html?id=&lt;&amp;&quot;&amp;lang=ja&amp;dnt=true" height="1" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>',
  ],
  [
    '',
    'ja',
    '<iframe class="x-post" data-viewer-post="" title="X の投稿" data-viewer-post-src="https://platform.twitter.com/embed/Tweet.html?id=&amp;lang=ja&amp;dnt=true" height="1" loading="lazy" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"></iframe>',
  ],
] as const)(
  'Given ID "%s" in %s, when rendered, then the frame escapes its attributes',
  (postId, lang, expected) => {
    expect(String(<XPostFrame postId={postId} lang={lang} />)).toBe(expected)
  },
)
