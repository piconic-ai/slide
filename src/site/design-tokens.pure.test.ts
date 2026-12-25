import { html } from 'hono/html'
import { expect, test } from 'vitest'
import {
  designTokensCss,
  designTokensCssRaw,
  stageColors,
} from './design-tokens'

test('Given designTokensCss, When inspected, Then it declares the values of DESIGN.md and the full font stacks', () => {
  expect(designTokensCss).toContain(':root {')
  for (const declaration of [
    // Colors: black, white, grey and red; yellow for "on", blue for the focus.
    '--background: #ffffff;',
    '--foreground: #000000;',
    '--primary: #000000;',
    '--secondary: #ebebeb;',
    '--muted-foreground: #595959;',
    '--destructive: #c4161c;',
    '--border: #0000001f;',
    '--input: #000000;',
    '--dash: #8c8c8c;',
    '--ring: #5b8cff;',
    '--on: #ffd23c;',
    '--stage: #000000;',
    // Sizes of the letters.
    '--text-large: clamp(30px, 3.9vw, 54px);',
    '--text-medium: clamp(26px, 2.8vw, 40px);',
    '--text-small: clamp(20px, 1.9vw, 27px);',
    '--text-label: 17px;',
    '--text-body: 17px;',
    '--text-note: 15px;',
    // Lines and corners.
    '--line: 2.5px;',
    '--radius: 18px;',
    '--radius-full: 9999px;',
  ]) {
    expect(designTokensCss).toContain(declaration)
  }
  expect(designTokensCss).not.toContain('--shadow')
  expect(designTokensCss).toContain(
    "--font-head: Outfit, 'LINE Seed JP', 'Outfit Fallback',",
  )
  expect(designTokensCss).toMatch(/--font-sans:[^;]*['"]Segoe UI['"]/)
  expect(designTokensCss).toMatch(/--font-sans:[^;]*['"]Hiragino Sans['"]/)
  expect(designTokensCss).toMatch(/--font-sans:[^;]*['"]Noto Sans JP['"]/)
  expect(designTokensCss).toContain('SFMono-Regular')
})

test('Given a style element that embeds designTokensCssRaw, When rendered to a string, Then font names keep real quotes', async () => {
  const page = String(
    await html`<style>
      ${designTokensCssRaw}
    </style>`,
  )
  expect(page).toContain('<style>')
  expect(page).not.toContain('&quot;')
  expect(page).not.toContain('&#39;')
  expect(page).toMatch(/['"]Segoe UI['"]/)
  expect(page).toMatch(/['"]Hiragino Sans['"]/)
  expect(page).toMatch(/['"]Noto Sans JP['"]/)
})

test('Given shared page chrome, When anything is focused with the keyboard, Then one outline marks it', async () => {
  const { pageStyle } = await import('./page-style')
  const css = String(await pageStyle)
  expect(css).toMatch(
    /\n\s*:focus-visible\s*\{\s*outline:\s*4px solid var\(--ring\);\s*outline-offset:\s*3px;/,
  )
})

test('Given the stage colours a script draws inside a slide, When compared with DESIGN.md and the CSS variables, Then they are the stage and the inverse ink', () => {
  expect(stageColors).toEqual({ stage: '#000000', inverseInk: '#ffffff' })
  expect(designTokensCss).toContain(`--stage: ${stageColors.stage};`)
})
