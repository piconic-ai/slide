/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { HelpArticleLink } from './HelpArticleLink'
test.each([
  [
    'safety',
    'block-user',
    'Block',
    '<a class="help-link" href="/help/safety/block-user">Block</a>',
  ],
  [
    'community',
    'create-community',
    '<&"',
    '<a class="help-link" href="/help/community/create-community">&lt;&amp;&quot;</a>',
  ],
] as const)(
  'F36-AC26: Given article %s/%s, When rendered, Then the link points to the article',
  (aim, slug, label, expected) => {
    expect(
      String(<HelpArticleLink aim={aim} slug={slug} label={label} />),
    ).toBe(expected)
  },
)
