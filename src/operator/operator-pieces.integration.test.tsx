/** @jsxImportSource hono/jsx */
import { expect, test } from 'vitest'
import { NotConfigured } from '@/components/NotConfigured'
import { PendingNote } from '@/components/PendingNote'
import { TimeTag } from '@/components/TimeTag'
import { OperatorNav } from '@/components/OperatorNav'
import { OPERATOR_PAGES, type OperatorPagePath } from './operator-nav'
import { withoutBfMarks } from '../site/test-bf-marks'

test('Given one missing name, When rendered, Then it preserves the markup', () => {
  expect(
    withoutBfMarks(String(<NotConfigured missing={['A']} doc="d.md" />)),
  ).toBe(
    '<p class="not-configured" role="status">未設定: <code>A</code> が設定されていません。設定の手順は <code>d.md</code> を見てください。</p>',
  )
})

test('Given several names with markup, When rendered, Then it preserves the markup', () => {
  expect(
    withoutBfMarks(String(<NotConfigured missing={['', '&<"']} doc={'<&"'} />)),
  ).toBe(
    '<p class="not-configured" role="status">未設定: <code></code>、<code>&amp;&lt;&quot;</code> が設定されていません。設定の手順は <code>&lt;&amp;&quot;</code> を見てください。</p>',
  )
})

test('Given an unfinished frame, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<PendingNote />))).toBe(
    '<p class="pending-note">準備中です。</p>',
  )
})

test('Given the epoch, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={0} />))).toBe(
    '<time datetime="1970-01-01T00:00:00.000Z">1970-01-01T00:00:00.000Z</time>',
  )
})

test('Given a negative timestamp, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={-1} />))).toBe(
    '<time datetime="1969-12-31T23:59:59.000Z">1969-12-31T23:59:59.000Z</time>',
  )
})

test('Given no timestamp, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={null} />))).toBe(
    'まだありません',
  )
})

test('Given a custom fallback, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={null} none={'-'} />))).toBe(
    '-',
  )
})

test('Given an empty fallback, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={null} none={''} />))).toBe('')
})

test('Given /, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<OperatorNav current="/" />))).toBe(
    '<nav class="operator-nav" aria-label="運営の画面"><ul><li><a href="/" aria-current="page">運営</a></li><li><a href="/metrics">計測</a></li><li><a href="/operations">運用</a></li></ul></nav>',
  )
})

test('Given /metrics, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<OperatorNav current="/metrics" />))).toBe(
    '<nav class="operator-nav" aria-label="運営の画面"><ul><li><a href="/">運営</a></li><li><a href="/metrics" aria-current="page">計測</a></li><li><a href="/operations">運用</a></li></ul></nav>',
  )
})

test('Given /operations, When rendered, Then it preserves the markup', () => {
  expect(withoutBfMarks(String(<OperatorNav current="/operations" />))).toBe(
    '<nav class="operator-nav" aria-label="運営の画面"><ul><li><a href="/">運営</a></li><li><a href="/metrics">計測</a></li><li><a href="/operations" aria-current="page">運用</a></li></ul></nav>',
  )
})

test('Given one missing name, When drawn, Then it names the name and the document in one status paragraph', () => {
  const out = withoutBfMarks(
    String(
      <NotConfigured
        missing={['DISCORD_WEBHOOK_URL']}
        doc={'docs/dev/alerts.md'}
      />,
    ),
  )
  expect(out).toContain('role="status"')
  expect(out).toContain('<code>DISCORD_WEBHOOK_URL</code>')
  expect(out).toContain('<code>docs/dev/alerts.md</code>')
  expect(out).toContain('未設定')
  expect(out.match(/<p /g)).toHaveLength(1)
})

test('Given several missing names, When drawn, Then every name shows once and they are separated', () => {
  const out = withoutBfMarks(
    String(
      <NotConfigured missing={['A_ONE', 'B_TWO', 'C_THREE']} doc={'d.md'} />,
    ),
  )
  for (const name of ['A_ONE', 'B_TWO', 'C_THREE'])
    expect(out.split(`<code>${name}</code>`)).toHaveLength(2)
  expect(out).toContain('</code>、<code>')
})

test('Given names or a path with markup, When drawn, Then the markup is escaped', () => {
  const out = withoutBfMarks(
    String(
      <NotConfigured
        missing={['<script>alert(1)</script>']}
        doc={'"><img src=x onerror=1>'}
      />,
    ),
  )
  expect(out).not.toContain('<script>')
  expect(out).not.toContain('<img')
  expect(out).toContain('&lt;script&gt;')
})

test('Given a frame not built yet, When its note is drawn, Then it is one line saying so', () => {
  expect(withoutBfMarks(String(<PendingNote />))).toContain('準備中です。')
})

test.each(OPERATOR_PAGES.map((page) => page.path))(
  'Given the page %s, When the navigation is drawn, Then only that link is the current page and all three links exist',
  (path: OperatorPagePath) => {
    const out = withoutBfMarks(String(<OperatorNav current={path} />))
    expect(out.match(/aria-current="page"/g)).toHaveLength(1)
    expect(out).toMatch(new RegExp(`href="${path}"\\s+aria-current="page"`))
    expect(out).not.toContain(`aria-current=""`)
    for (const page of OPERATOR_PAGES)
      expect(out).toContain(`href="${page.path}"`)
    expect(out).toContain('aria-label="運営の画面"')
  },
)

test('Given a moment in seconds, When it is shown, Then it is ISO 8601 in UTC, as a time element', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={1_795_000_000} />))).toBe(
    '<time datetime="2026-11-18T11:06:40.000Z">2026-11-18T11:06:40.000Z</time>',
  )
})

test('Given no moment, When it is shown, Then it reads as the words given, or "まだありません"', () => {
  expect(withoutBfMarks(String(<TimeTag seconds={null} />))).toBe(
    'まだありません',
  )
  expect(withoutBfMarks(String(<TimeTag seconds={null} none="-" />))).toBe('-')
})
