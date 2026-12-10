import { expect, test } from 'vitest'
import { Notice } from './Notice'

test('Given no children, When rendered, Then the notice is an empty paragraph', () => {
  expect(String(<Notice tone="danger" />)).toBe('<p class="notice-danger"></p>')
})

test('Given a field error, When rendered, Then its ID and text are escaped', () => {
  expect(
    String(
      <Notice tone="danger" fieldError id={'a"'} role="alert">
        {'a & <b>'}
      </Notice>,
    ),
  ).toBe(
    '<p class="notice-danger field-error" id="a&quot;" role="alert">a &amp; &lt;b&gt;</p>',
  )
})
