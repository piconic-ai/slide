/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { Notice } from '@/components/Notice'
import { NoticeBlock } from '@/components/NoticeBlock'
import { withoutClientData } from './test-bf-marks'

test.each([
  [
    <Notice tone="danger">{'a & <b>"'}</Notice>,
    '<p class="notice-danger">a &amp; &lt;b&gt;&quot;</p>',
  ],
  [
    <Notice tone="danger" role="alert">
      <strong>text</strong>
    </Notice>,
    '<p class="notice-danger" role="alert"><strong>text</strong></p>',
  ],
  [
    <Notice tone="danger" id="notice-order-problem" role="alert">
      text
    </Notice>,
    '<p class="notice-danger" id="notice-order-problem" role="alert">text</p>',
  ],
  [
    <Notice tone="danger" fieldError role="alert">
      text
    </Notice>,
    '<p class="notice-danger field-error" role="alert">text</p>',
  ],
  [
    <Notice tone="danger" fieldError id="problem" role="alert">
      text
    </Notice>,
    '<p class="notice-danger field-error" id="problem" role="alert">text</p>',
  ],
  [
    <Notice tone="danger" role="status">
      text
    </Notice>,
    '<p class="notice-danger" role="status">text</p>',
  ],
  [
    <Notice tone="warning" role="alert">
      text
    </Notice>,
    '<p class="notice-warning" role="alert">text</p>',
  ],
  [
    <Notice tone="warning" role="status">
      text
    </Notice>,
    '<p class="notice-warning" role="status">text</p>',
  ],
  [
    <Notice tone="warning" role="note">
      text
    </Notice>,
    '<p class="notice-warning" role="note">text</p>',
  ],
  [
    <Notice tone="success" role="status">
      text
    </Notice>,
    '<p class="notice-success" role="status">text</p>',
  ],
  [
    <NoticeBlock tone="danger" role="alert">
      <p>first</p>
      <p>second</p>
    </NoticeBlock>,
    '<div class="notice-danger" role="alert"><p>first</p><p>second</p></div>',
  ],
  [
    <NoticeBlock tone="warning" stack role="alert">
      <p>first</p>
      <p>second</p>
    </NoticeBlock>,
    '<div class="notice-warning notice-stack" role="alert"><p>first</p><p>second</p></div>',
  ],
  [
    <NoticeBlock tone="success" stack role="status">
      <p>first</p>
      <p>second</p>
    </NoticeBlock>,
    '<div class="notice-success notice-stack" role="status"><p>first</p><p>second</p></div>',
  ],
] as const)(
  'Given notice form %#, When rendered, Then its markup is preserved',
  (notice, expected) => {
    const html = String(notice)
    expect(html).not.toMatch(/display:contents|\sstyle=/i)
    expect(withoutClientData(html)).toBe(expected)
  },
)
