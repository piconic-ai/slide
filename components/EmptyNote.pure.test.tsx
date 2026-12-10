import { expect, test } from 'vitest'
import { EmptyNote } from './EmptyNote'

test('Given empty children, When rendered, Then the root is empty', () => {
  expect(String(<EmptyNote />)).toBe('<p class="empty"></p>')
})

test('Given reserved characters, When rendered, Then text is escaped', () => {
  expect(String(<EmptyNote>{'a & <b>"'}</EmptyNote>)).toBe(
    '<p class="empty">a &amp; &lt;b&gt;&quot;</p>',
  )
})
