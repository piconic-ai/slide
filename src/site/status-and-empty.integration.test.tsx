/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { StatusChip } from '@/components/StatusChip'
import { EmptyState } from '@/components/EmptyState'
import { EmptyNote } from '@/components/EmptyNote'
import { withoutClientData } from './test-bf-marks'

const text = 'a & <b>"'
test.each([
  [
    <StatusChip state="draft">
      {text}
      <em>x</em>
    </StatusChip>,
    '<span class="status-chip status-draft">a &amp; &lt;b&gt;&quot;<em>x</em></span>',
  ],
  [
    <StatusChip state="public">
      {text}
      <em>x</em>
    </StatusChip>,
    '<span class="status-chip status-public">a &amp; &lt;b&gt;&quot;<em>x</em></span>',
  ],
  [
    <StatusChip state="paused">
      {text}
      <em>x</em>
    </StatusChip>,
    '<span class="status-chip status-paused">a &amp; &lt;b&gt;&quot;<em>x</em></span>',
  ],
  [
    <StatusChip state="paused" pendingChip hidden={false}>
      {text}
      <em>x</em>
    </StatusChip>,
    '<span class="status-chip status-paused" data-pending-chip="true">a &amp; &lt;b&gt;&quot;<em>x</em></span>',
  ],
  [
    <StatusChip state="paused" pendingChip hidden={true}>
      {text}
      <em>x</em>
    </StatusChip>,
    '<span class="status-chip status-paused" data-pending-chip="true" hidden="">a &amp; &lt;b&gt;&quot;<em>x</em></span>',
  ],
  [
    <EmptyState>
      {text}
      <em>x</em>
    </EmptyState>,
    '<div class="empty-state">a &amp; &lt;b&gt;&quot;<em>x</em></div>',
  ],
  [
    <EmptyNote>
      {text}
      <em>x</em>
    </EmptyNote>,
    '<p class="empty">a &amp; &lt;b&gt;&quot;<em>x</em></p>',
  ],
  [
    <EmptyState>
      <p>None</p>
      <a href="/">Browse</a>
    </EmptyState>,
    '<div class="empty-state"><p>None</p><a href="/">Browse</a></div>',
  ],
] as const)(
  'Given form %#, When rendered, Then its HTML is preserved',
  (node, expected) => {
    const html = String(node)
    expect(html).not.toContain('display:contents')
    expect(html).not.toContain('style=')
    expect(withoutClientData(html)).toBe(expected)
  },
)
