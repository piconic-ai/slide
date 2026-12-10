import { expect, test } from 'vitest'
import { StatusChip } from './StatusChip'

test('Given empty children, When rendered, Then the root is empty', () => {
  expect(String(<StatusChip state="draft" />)).toBe(
    '<span class="status-chip status-draft"></span>',
  )
})

test('Given reserved characters, When rendered, Then text is escaped', () => {
  expect(
    String(
      <StatusChip state="paused" pendingChip hidden>
        {'a & <b>"'}
      </StatusChip>,
    ),
  ).toBe(
    '<span class="status-chip status-paused" data-pending-chip="true" hidden="">a &amp; &lt;b&gt;&quot;</span>',
  )
})
