import { expect, test } from 'vitest'
import { EmptyState } from './EmptyState'

test('Given empty children, When rendered, Then the root is empty', () => {
  expect(String(<EmptyState />)).toBe('<div class="empty-state"></div>')
})

test('Given reserved characters, When rendered, Then text is escaped', () => {
  expect(String(<EmptyState>{'a & <b>"'}</EmptyState>)).toBe(
    '<div class="empty-state">a &amp; &lt;b&gt;&quot;</div>',
  )
})
