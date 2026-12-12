/** @jsxImportSource hono/jsx */
import { expect, it } from 'vitest'
import { ExternalDocumentCard } from '@/components/ExternalDocumentCard'
import { MoreMenu } from '@/components/MoreMenu'
import { withoutBfMarks } from '../site/test-bf-marks'

const talk = {
  id: 1,
  title: 'Slide',
  presenter: 'Ada',
  url: 'https://example.com/s',
}
const cases = [
  {
    label: 'a presenter and no children',
    talk,
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/s" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p></li>',
  },
  {
    label: 'an empty presenter',
    talk: { ...talk, presenter: '' },
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/s" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a></li>',
  },
  {
    label: 'an anchor',
    talk,
    anchor: 'external-talks',
    expected:
      '<li class="deck-card"><a id="external-talks" class="card-cover compact-slide" href="/view/example.com/s" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p></li>',
  },
  {
    label: 'an action link',
    talk,
    children: <a href="/x">Edit</a>,
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/s" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p><a href="/x">Edit</a></li>',
  },
  {
    label: 'a menu with two links',
    talk,
    children: (
      <MoreMenu lang="ja">
        <a href="/x">Edit</a>
        <a href="/y">Delete</a>
      </MoreMenu>
    ),
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/s" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p><details class="action-menu more-menu" data-menu=""><summary class="button-icon" aria-label="そのほかの操作"><span aria-hidden="true">⋯</span></summary><div class="menu-items"><a href="/x">Edit</a><a href="/y">Delete</a></div></details></li>',
  },
  {
    label: 'a title requiring escaping',
    talk: { ...talk, title: 'A & <B> "C"' },
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/s" aria-label="A &amp; &lt;B&gt; &quot;C&quot;"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;B&gt; &quot;C&quot;</span><noscript><span class="deck-cover-name" aria-hidden="true">A &amp; &lt;B&gt; &quot;C&quot;</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p></li>',
  },
  {
    label: 'a path and query',
    talk: { ...talk, url: 'https://example.com/path/s?a=1&b=2' },
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/path/s?a=1&amp;b=2" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/1" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p></li>',
  },
  {
    label: 'id zero',
    talk: { ...talk, id: 0 },
    expected:
      '<li class="deck-card"><a class="card-cover compact-slide" href="/view/example.com/s" aria-label="Slide"><span class="deck-cover" data-hold-name=""><span class="deck-cover-name" aria-hidden="true">Slide</span><noscript><span class="deck-cover-name" aria-hidden="true">Slide</span></noscript><img data-cover="" src="/covers/external-talk/0" alt="" loading="lazy" referrerpolicy="no-referrer"/></span></a><p class="card-meta">Ada</p></li>',
  },
]

it.each(cases)(
  'F46-AC45 F46-AC41 F45-AC10: Given $label, when rendered, then the card preserves its HTML',
  ({ talk, anchor, children, expected }) => {
    const actual = String(
      <ExternalDocumentCard talk={talk} anchor={anchor}>
        {children}
      </ExternalDocumentCard>,
    )
    expect(withoutBfMarks(actual)).toBe(expected)
  },
)
