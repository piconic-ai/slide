import { expect, test } from 'vitest'
import { NotConfigured } from './NotConfigured'

test('Given one missing name, When rendered, Then it preserves the markup', () => {
  expect(String(<NotConfigured missing={['A']} doc="d.md" />)).toBe(
    '<p class="not-configured" role="status">未設定: <code>A</code> が設定されていません。設定の手順は <code>d.md</code> を見てください。</p>',
  )
})

test('Given several names with markup, When rendered, Then it preserves the markup', () => {
  expect(String(<NotConfigured missing={['', '&<"']} doc={'<&"'} />)).toBe(
    '<p class="not-configured" role="status">未設定: <code></code>、<code>&amp;&lt;&quot;</code> が設定されていません。設定の手順は <code>&lt;&amp;&quot;</code> を見てください。</p>',
  )
})
