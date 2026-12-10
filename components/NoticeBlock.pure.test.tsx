import { expect, test } from 'vitest'
import { NoticeBlock } from './NoticeBlock'

test('Given stacked paragraphs, When rendered, Then the block keeps both children', () => {
  expect(
    String(
      <NoticeBlock tone="warning" stack role="alert">
        <p>A</p>
        <p>B</p>
      </NoticeBlock>,
    ),
  ).toBe(
    '<div class="notice-warning notice-stack" role="alert"><p>A</p><p>B</p></div>',
  )
})

test('Given no modifiers or children, When rendered, Then the block is empty', () => {
  expect(String(<NoticeBlock tone="danger" />)).toBe(
    '<div class="notice-danger"></div>',
  )
})
