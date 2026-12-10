/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { DownloadLinks } from './DownloadLinks'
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
    expect(String(links.length ? <DownloadLinks links={links} /> : '')).toBe(
      expected,
    )
  },
)
