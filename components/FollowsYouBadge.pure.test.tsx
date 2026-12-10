/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { FollowsYouBadge } from './FollowsYouBadge'
test.each([
  [
    'フォローされています',
    '<span class="follows-you">フォローされています</span>',
  ],
  ['Follows you', '<span class="follows-you">Follows you</span>'],
] as const)(
  'Given label %s, When rendered, Then the badge shows the label',
  (label, expected) => {
    expect(String(<FollowsYouBadge label={label} />)).toBe(expected)
  },
)
