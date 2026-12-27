/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { CompactDeckCard } from '@/components/CompactDeckCard'
import { withoutClientData } from './test-bf-marks'

const base = {
  name: 'Talk',
  href: '/talk',
  coverUrl: '/cover',
  deploymentId: 'v1',
  avatarUrl: '/face',
  authorHref: '/@alice',
  handle: 'alice',
}
const published =
  '<a class="card-cover compact-slide" href="/talk" aria-label="Talk" bf-r="" bf-p="{&quot;href&quot;:&quot;/talk&quot;,&quot;name&quot;:&quot;Talk&quot;,&quot;coverUrl&quot;:&quot;/cover&quot;,&quot;previewPages&quot;:[&quot;/covers/v1/1.jpg&quot;,&quot;/covers/v1/2.jpg&quot;,&quot;/covers/v1/3.jpg&quot;]}"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Talk</span><img data-cover="true" src="/cover" alt="Talk" aria-hidden="true" loading="lazy" referrerpolicy="no-referrer"/><img data-preview-image="true" hidden="" alt=""/></span></a>'
const plain =
  '<a class="card-cover compact-slide" href="/talk" aria-label="Talk"><span class="deck-cover"><span class="deck-cover-name" aria-hidden="true">Talk</span></span></a>'
const escaped =
  '<a class="card-cover compact-slide" href="/talk" aria-label="A &amp; &lt;&quot;B&quot;&gt;" bf-r="" bf-p="{&quot;href&quot;:&quot;/talk&quot;,&quot;name&quot;:&quot;A &amp; &lt;\\&quot;B\\&quot;&gt;&quot;,&quot;coverUrl&quot;:&quot;/cover&quot;,&quot;previewPages&quot;:[&quot;/covers/v1/1.jpg&quot;,&quot;/covers/v1/2.jpg&quot;,&quot;/covers/v1/3.jpg&quot;]}"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;&quot;B&quot;&gt;</span><img data-cover="true" src="/cover" alt="A &amp; &lt;&quot;B&quot;&gt;" aria-hidden="true" loading="lazy" referrerpolicy="no-referrer"/><img data-preview-image="true" hidden="" alt=""/></span></a>'
const cases = [
  {
    given: 'a published cover',
    changes: {},
    action: false,
    cover: published,
    initial: 'A',
  },
  {
    given: 'no cover',
    changes: { coverUrl: null },
    action: false,
    cover: plain,
    initial: 'A',
  },
  {
    given: 'a cover without a deployment',
    changes: { deploymentId: null },
    action: false,
    cover: plain,
    initial: 'A',
  },
  {
    given: 'an action link',
    changes: {},
    action: true,
    cover: published,
    initial: 'A',
  },
  {
    given: 'one lower-case handle character',
    changes: { handle: 'x' },
    action: false,
    cover: published,
    initial: 'X',
  },
  {
    given: 'an empty handle',
    changes: { handle: '' },
    action: false,
    cover: published,
    initial: '',
  },
  {
    given: 'a name requiring HTML escaping',
    changes: { name: 'A & <"B">' },
    action: false,
    cover: escaped,
    initial: 'A',
  },
]

test.each(cases)(
  'F46-AC45 F45-AC4 F30-AC67 F47-AC20: Given $given, When rendered, Then the card preserves its cover, author and optional action',
  ({ changes, action, cover, initial }) => {
    const deck = { ...base, ...changes }
    const child = action ? <a href="/remove">Remove</a> : undefined
    const raw = String(<CompactDeckCard deck={deck}>{child}</CompactDeckCard>)
    if (deck.coverUrl && deck.deploymentId) {
      expect(raw).toContain('bf-p=')
      for (const page of [1, 2, 3])
        expect(raw).toContain(`/covers/v1/${page}.jpg`)
    }
    const expected = `<li class="deck-card">${cover}<p class="card-meta"><a class="card-author" href="/@alice"><span class="card-author-face" aria-hidden="true">${initial}<img data-cover="" src="/face" srcset="/face?s=96 96w, /face 256w" sizes="20px" alt="" loading="lazy" referrerpolicy="no-referrer"/></span>@${deck.handle}</a>${action ? '<a href="/remove">Remove</a>' : ''}</p></li>`
    expect(withoutClientData(raw)).toBe(withoutClientData(expected))
  },
)
