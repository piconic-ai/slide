/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { PageInputGroup } from '@/components/ui/input-group/server'
import { DownloadLinks } from '@/components/DownloadLinks'
import { HelpArticleLink } from '@/components/HelpArticleLink'
import { FollowsYouBadge } from '@/components/FollowsYouBadge'
import { followsYouLabel } from '../follows/pages'
import { withoutBfMarks } from './test-bf-marks'
test.each([
  [
    '@',
    '<div class="prefixed-field"><span aria-hidden="true">@</span><input name="handle"/></div>',
  ],
  [
    '',
    '<div class="prefixed-field"><span aria-hidden="true"></span><input name="handle"/></div>',
  ],
  [
    'a&b<c',
    '<div class="prefixed-field"><span aria-hidden="true">a&amp;b&lt;c</span><input name="handle"/></div>',
  ],
] as const)(
  'Given prefix %s, When rendered, Then the prefix precedes the input',
  (prefix, expected) => {
    expect(
      withoutBfMarks(
        String(
          <PageInputGroup prefix={prefix}>
            <input name="handle" />
          </PageInputGroup>,
        ),
      ),
    ).toBe(expected)
  },
)

test.each([
  [[], ''],
  [
    [{ href: '/a', label: 'A' }],
    '<ul class="download-links" role="list"><li><a href="/a" data-bf-router="false">A</a></li></ul>',
  ],
  [
    [
      { href: '/a', label: 'A' },
      { href: '/b', label: 'B' },
      { href: '/c', label: 'C' },
    ],
    '<ul class="download-links" role="list"><li><a href="/a" data-bf-router="false">A</a></li><li><a href="/b" data-bf-router="false">B</a></li><li><a href="/c" data-bf-router="false">C</a></li></ul>',
  ],
  [
    [{ href: '/a?q="<&', label: '<&"' }],
    '<ul class="download-links" role="list"><li><a href="/a?q=&quot;&lt;&amp;" data-bf-router="false">&lt;&amp;&quot;</a></li></ul>',
  ],
] as const)(
  'Given download links %j, When rendered, Then their markup preserves order and escaping',
  (links, expected) => {
    expect(
      withoutBfMarks(
        String(links.length ? <DownloadLinks links={links} /> : ''),
      ),
    ).toBe(expected)
  },
)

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
      withoutBfMarks(
        String(<HelpArticleLink aim={aim} slug={slug} label={label} />),
      ),
    ).toBe(expected)
  },
)

test.each([
  ['ja', '<span class="follows-you">フォローされています</span>'],
  ['en', '<span class="follows-you">Follows you</span>'],
] as const)(
  'Given language %s, When rendered, Then the badge shows its localized label',
  (lang, expected) => {
    expect(
      withoutBfMarks(String(<FollowsYouBadge label={followsYouLabel(lang)} />)),
    ).toBe(expected)
  },
)
