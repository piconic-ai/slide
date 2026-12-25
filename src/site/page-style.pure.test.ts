import { expect, test } from 'vitest'
import { viewerStyle } from '../share/viewer-style'
import { pageStyle } from './page-style'

/** Each rule of a style sheet: its selectors and its declarations. */
const rulesOf = (css: string) =>
  // Comments go first, so none is read as a selector.
  [
    ...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g),
  ].map(([, selectors, body]) => ({
    selectors: selectors!.trim(),
    body: body!,
  }))

// The formatter may wrap a long selector; compare it on one line.
const flatRulesOf = (css: string) =>
  rulesOf(css).map((rule) => ({
    ...rule,
    selectors: rule.selectors
      .replace(/\s+/g, ' ')
      .replace(/\( /g, '(')
      .replace(/ \)/g, ')'),
  }))

const sheets = [String(pageStyle), String(viewerStyle)]

test('Given the dialogs of the login prompt and the link check, When their panels are styled, Then they have the black line of what opens over a page (DESIGN.md)', () => {
  const panels = rulesOf(String(pageStyle)).filter(({ selectors }) =>
    selectors
      .split(',')
      .map((selector) => selector.trim())
      .some((selector) =>
        ['.login-prompt-panel', '.link-check-panel'].includes(selector),
      ),
  )
  expect(panels.length).toBeGreaterThan(0)
  for (const { body } of panels) {
    expect(body).toContain('border: var(--line) solid var(--foreground)')
    expect(body).toContain('border-radius: var(--radius)')
  }
})

test('Given the styles of the pages and the viewer, When their shadows are read, Then the only one is the edge laid inside a slide (DESIGN.md: no shadows)', () => {
  const shadowed = sheets
    .flatMap(rulesOf)
    .filter(({ body }) => /box-shadow\s*:/.test(body))
  expect(shadowed.length).toBeGreaterThan(0)
  for (const { selectors, body } of shadowed) {
    expect(selectors).toMatch(/^\.deck-cover::after$/)
    expect(body).toMatch(
      /box-shadow:\s*(inset 0 0 0 1\.5px var\(--border\)|none);/,
    )
  }
})

test('F46-AC49: Given an external cover, When its image is pending or has failed, Then the name is hidden or visible respectively', () => {
  const rules = flatRulesOf(String(pageStyle))
  expect(rules).toContainEqual({
    selectors: '.deck-cover[data-hold-name] > .deck-cover-name',
    body: expect.stringContaining('visibility: hidden;'),
  })
  expect(rules).toContainEqual({
    selectors:
      '.deck-cover[data-hold-name]:has(> img[data-cover][hidden]) > .deck-cover-name',
    body: expect.stringContaining('visibility: visible;'),
  })
})

test('F03-AC219: Given a held cover, When its image is pending or has failed, Then a pale face pulses by opacity or the black stage returns', () => {
  const css = String(pageStyle)
  const rules = flatRulesOf(css)
  expect(rules).toContainEqual({
    selectors: '.deck-cover[data-hold-name]',
    body: expect.stringContaining('background: var(--secondary);'),
  })
  expect(rules).toContainEqual({
    selectors:
      '.deck-cover[data-hold-name]:is([data-loaded], :has(> img[data-cover][hidden]))',
    body: expect.stringContaining('background: var(--stage);'),
  })
  expect(rules).toContainEqual({
    selectors:
      '.deck-cover[data-hold-name]:is([data-loaded], :has(> img[data-cover][hidden]))::before',
    body: expect.stringContaining('display: none;'),
  })
  // Without script a failed image cannot be seen, so the name is shown.
  expect(css).toMatch(
    /@media \(scripting: none\)\s*\{[^@]*\.deck-cover\[data-hold-name\] > \.deck-cover-name\s*\{\s*visibility: visible;/,
  )
  // The pulse is drawn only when motion is welcome, and moves opacity alone.
  const motion = css.slice(css.indexOf('@keyframes cover-pulse'))
  expect(motion).toMatch(
    /cover-pulse\s*\{\s*50%\s*\{\s*opacity: 1;\s*\}\s*\}\s*@media \(prefers-reduced-motion: no-preference\)\s*\{\s*\.deck-cover\[data-hold-name\]::before\s*\{\s*animation: cover-pulse 1\.6s ease-in-out infinite;/,
  )
})
