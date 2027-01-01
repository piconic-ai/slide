import { createRoot } from '@barefootjs/client'
import { expect, test } from 'vitest'
import type { Handle } from '../src/share/handle'
import { withoutBfMarks } from '../src/site/test-bf-marks'
import { CommunityLinkRows } from './CommunityLinkRows'

function draw(props: Parameters<typeof CommunityLinkRows>[0]) {
  return createRoot((dispose) => {
    const html = withoutBfMarks(CommunityLinkRows(props).toString())
    dispose()
    return html
  })
}

test('F30-AC39, F30-AC104: Given one visible row, When drawing the form, Then only visible controls can submit and both actions skip validation', () => {
  const html = draw({
    rows: [
      { value: 'bad', problem: { kind: 'refused', reason: 'invalid' } },
      { value: '', problem: null },
    ],
    shown: 1,
    most: 2,
    problem: 'none',
    lang: 'en',
  })
  const fields = html.match(/<input\b[^>]*>/g) ?? []
  const buttons = html.match(/<button\b[^>]*>/g) ?? []
  expect(
    html.match(/<div[^>]*class="community-link-row"[^>]*hidden/g),
  ).toHaveLength(1)
  expect(fields).toHaveLength(2)
  expect(fields[0]).not.toContain('disabled')
  expect(fields[0]).toContain('name="link"')
  expect(fields[0]).toContain('aria-invalid="true"')
  expect(fields[0]).toContain('aria-describedby="community-link-0-error"')
  expect(html).toContain('id="community-link-0-error"')
  expect(html).toContain('Enter an address starting with https://.')
  expect(html).toContain('id="community-links-error"')
  expect(html).toContain('Enter at least one link.')
  expect(html).not.toContain('data-saved')
  expect(fields[1]).toContain('disabled')
  expect(fields[1]).not.toContain('aria-describedby')
  expect(buttons[0]).toContain('name="remove"')
  expect(buttons[0]).toContain('value="0"')
  expect(buttons[0]).not.toContain('disabled')
  expect(buttons[1]).toContain('disabled')
  expect(buttons[2]).toContain('name="add"')
  expect(buttons[2]).toContain('value="link"')
  expect(buttons[2]).not.toContain('disabled')
  for (const button of buttons) {
    expect(button).toContain('type="submit"')
    expect(button).toContain('formnovalidate')
  }
})

test('F30-AC104: Given a taken link at the limit, When drawing the rows, Then the error links to its owner and there is no way to add one', () => {
  const html = draw({
    rows: [
      {
        value: 'https://example.org/',
        saved: 'https://example.com/',
        problem: { kind: 'taken', handle: 'owner' as Handle },
      },
    ],
    shown: 1,
    most: 1,
    problem: null,
    lang: 'ja',
  })
  expect(html).toContain('data-saved="https://example.com/"')
  expect(html).toContain('aria-describedby="community-link-0-error"')
  expect(html).toMatch(
    /このリンクは <a[^>]*href="\/@owner"[^>]*target="_blank"[^>]*>slide\.community\/@owner<\/a> がすでに使っています。/,
  )
  expect(html).not.toContain('name="add"')
})
