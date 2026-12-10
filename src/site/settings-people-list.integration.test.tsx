/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { SettingsPeopleList } from '@/components/SettingsPeopleList'
import { withoutBfMarks } from './test-bf-marks'

const mute = { label: '解除', name: (h: string) => `@${h} のミュートを解除` }
const block = { label: 'Unblock', name: (h: string) => `Unblock @${h}` }

test.each([
  {
    action: '/mutes',
    handles: ['bob'],
    keys: ['bob'],
    release: mute,
    expected:
      '<ul class="settings-rows" role="list"><li><form method="post" action="/mutes/bob/release"><a href="/@bob">@bob</a><button class="button-secondary" type="submit" aria-label="@bob のミュートを解除">解除</button></form></li></ul>',
  },
  {
    action: '/blocks',
    handles: ['zoe', 'amy', 'bob'],
    keys: ['zoe', 'amy', 'bob'],
    release: block,
    expected:
      '<ul class="settings-rows" role="list"><li><form method="post" action="/blocks/zoe/release"><a href="/@zoe">@zoe</a><button class="button-secondary" type="submit" aria-label="Unblock @zoe">Unblock</button></form></li><li><form method="post" action="/blocks/amy/release"><a href="/@amy">@amy</a><button class="button-secondary" type="submit" aria-label="Unblock @amy">Unblock</button></form></li><li><form method="post" action="/blocks/bob/release"><a href="/@bob">@bob</a><button class="button-secondary" type="submit" aria-label="Unblock @bob">Unblock</button></form></li></ul>',
  },
  {
    action: '/mutes',
    handles: ['a&b"c', '<'],
    keys: ['a&amp;b&quot;c', '&lt;'],
    release: mute,
    expected:
      '<ul class="settings-rows" role="list"><li><form method="post" action="/mutes/a&amp;b&quot;c/release"><a href="/@a&amp;b&quot;c">@a&amp;b&quot;c</a><button class="button-secondary" type="submit" aria-label="@a&amp;b&quot;c のミュートを解除">解除</button></form></li><li><form method="post" action="/mutes/&lt;/release"><a href="/@&lt;">@&lt;</a><button class="button-secondary" type="submit" aria-label="@&lt; のミュートを解除">解除</button></form></li></ul>',
  },
] as const)(
  'F19-AC5, F32-AC10, F32-AC13: Given $handles, When rendering $action, Then the keyed release forms preserve their markup and order',
  ({ action, handles, keys, release, expected }) => {
    const rows = handles.map((handle) => ({
      handle,
      releaseName: release.name(handle),
    }))
    const html = String(
      <SettingsPeopleList
        rows={rows}
        action={action}
        releaseLabel={release.label}
      />,
    )
    expect(withoutBfMarks(html)).toBe(expected)
    expect(
      Array.from(
        html.matchAll(/<li\b[^>]* data-key="([^"]*)"/gu),
        (match) => match[1],
      ),
    ).toEqual(keys)
  },
)

test('Given no rows, When rendering the list, Then the list is empty', () => {
  expect(
    withoutBfMarks(
      String(<SettingsPeopleList rows={[]} action="/blocks" releaseLabel="" />),
    ),
  ).toBe('<ul class="settings-rows" role="list"></ul>')
})
