/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { LinkIcon } from './LinkIcon'

test.each([
  [
    'video',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="3"></rect><path d="M8.5 7.5v5l4-2.5z"></path></svg>',
  ],
  [
    'article',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5h6.5L15 6v11.5H5z"></path><path d="M11 2.5V6.5h4"></path><path d="M7.5 10h5M7.5 13h5"></path></svg>',
  ],
  [
    'event',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="14" height="12.5" rx="2"></rect><path d="M3 8.5h14M7 2.5v4M13 2.5v4"></path></svg>',
  ],
  [
    'other',
    '<svg class="link-icon" viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-.8.8M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l.8-.8"></path></svg>',
  ],
] as const)(
  'Given %s, when rendered, then its decorative icon is preserved',
  (kind, expected) => {
    expect(String(<LinkIcon kind={kind} />)).toBe(expected)
  },
)
