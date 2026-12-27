import { raw } from 'hono/html'
import type { SlideColours } from '../decks/slide-colours'
import { POP, POP_MS } from './springs'

/**
 * The stage behind a slide and the letters on it, for what the service
 * draws inside a slide's own document, where the CSS variables below do not
 * reach: the page script reads its label colours from here.
 */
export const stageColors = {
  stage: '#000000',
  inverseInk: '#ffffff',
} as const

/** What the page of a planned stop, which has no stylesheet, shares with the rest. */
export const frameColors = {
  secondary: '#ebebeb',
  background: '#ffffff',
  foreground: '#000000',
  border: '#0000001f',
  ring: '#5b8cff',
} as const

/**
 * The two colours of a slide, its author's disc and its reader's, by the name
 * of the pair (DESIGN.md, "色"). No other part of the service has a colour.
 */
export const slideColours: Readonly<
  Record<SlideColours, readonly [author: string, reader: string]>
> = {
  'lemon-soda': ['#ffd23c', '#45c8f2'],
  'sakura-mochi': ['#ff8fbe', '#7ccf5a'],
  mikan: ['#ff8f2b', '#ffd23c'],
  'cream-soda': ['#2fc27e', '#ffe9a8'],
  grape: ['#a07bff', '#a9dc3f'],
  'strawberry-milk': ['#ff5a6e', '#ffc4d4'],
  'choco-mint': ['#6fe3c4', '#4a2c24'],
  ramune: ['#5b8cff', '#bfeaff'],
  'black-sesame': ['#35353b', '#cfcfd4'],
  hojicha: ['#ab8262', '#ecdfcc'],
  matcha: ['#8aa35e', '#e8e5cf'],
  blueberry: ['#4b5b88', '#d2d8e8'],
}

const channel = (value: number) =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4

/** How bright a colour is to the eye, from 0 to 1 (WCAG). */
const brightness = (hex: string) =>
  [1, 3, 5]
    .map((at) => channel(parseInt(hex.slice(at, at + 2), 16) / 255))
    .reduce((sum, light, n) => sum + light * [0.2126, 0.7152, 0.0722][n]!, 0)

/** The contrast of two colours, from 1 to 21 (WCAG). */
export function contrastOf(one: string, other: string) {
  const [dark, light] = [brightness(one), brightness(other)].sort(
    (a, b) => a - b,
  )
  return (light! + 0.05) / (dark! + 0.05)
}

/** Black or white, whichever is read better on a disc (F03-AC230). */
export const inkOn = (colour: string) =>
  contrastOf('#ffffff', colour) > contrastOf('#000000', colour)
    ? stageColors.inverseInk
    : stageColors.stage

/**
 * What headings, names and buttons are set in; see DESIGN.md, "書体". Latin
 * letters take the first face and Japanese the second (src/site/font-faces.ts).
 * The others stand in until the files arrive, and when they do not.
 */
export const HEAD_FONTS =
  "Outfit, 'LINE Seed JP', 'Outfit Fallback', 'Hiragino Sans', 'Noto Sans JP', sans-serif"

/**
 * Shared design tokens of every service page. Names are the shadcn/ui ones
 * where there is one, so that a part taken from the BarefootJS registry finds
 * its values; the values are those of DESIGN.md, which changes first.
 *
 * Use `designTokensCssRaw` inside `hono/html` templates so quoted font
 * families are not escaped to `&quot;`. Plain string pages can use
 * `designTokensCss` directly.
 */
export const designTokensCss = `:root {
  /* Colors: black, white, grey and red. Yellow is only for
     what is on and for publishing, blue only for the outline of the focus. */
  --background: ${frameColors.background};
  --foreground: ${frameColors.foreground};
  --card: #ffffff;
  --card-foreground: #000000;
  --primary: #000000;
  --primary-foreground: #ffffff;
  --primary-hover: #3d3d3d;
  --secondary: ${frameColors.secondary};
  --secondary-foreground: #000000;
  --muted: #ebebeb;
  --muted-foreground: #595959;
  --disabled-foreground: #757575;
  --accent: #ebebeb;
  --accent-foreground: #000000;
  --destructive: #c4161c;
  --destructive-foreground: #ffffff;
  /* The edge of a slide and the lines between rows; --input is the line of
     what is pressed or written in. */
  --border: ${frameColors.border};
  --input: #000000;
  --dash: #8c8c8c;
  --zone: #fafafa;
  --ring: ${frameColors.ring};
  --on: #ffd23c;
  --stage: ${stageColors.stage};

  /* The colors of a sticky note, at its folded corner alone, and its edge. */
  --note-edge: #d0d0d0;
  --note-red: #ff8f8f;
  --note-orange: #ffb36b;
  --note-yellow: #ffdf5c;
  --note-green: #8fdc9a;
  --note-navy: #8fb8ff;

  /* Community colors (third scope, D-45): the cover pattern and the logo's
     initial only. Light, middle and dark of each. */
  --community-red-light: #e8848a;
  --community-red: #c8242e;
  --community-red-dark: #9a1b22;
  --community-orange-light: #f2a06b;
  --community-orange: #e2692b;
  --community-orange-dark: #b9501e;
  --community-yellow-light: #f7d46a;
  --community-yellow: #f2b71c;
  --community-yellow-dark: #d4961a;
  --community-green-light: #6fae84;
  --community-green: #2f7a4a;
  --community-green-dark: #1f5a36;
  --community-navy-light: #6e86b8;
  --community-navy: #26407a;
  --community-navy-dark: #1a2c57;

  /* Type — headings, names and buttons in the faces of the service, what is
     read or written in the device's own. */
  --font-head: ${HEAD_FONTS};
  --font-sans:
    system-ui, -apple-system, 'Segoe UI', 'Hiragino Sans', 'Noto Sans JP',
    sans-serif;
  --font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --text-large: clamp(30px, 3.9vw, 54px);
  --text-medium: clamp(26px, 2.8vw, 40px);
  --text-small: clamp(20px, 1.9vw, 27px);
  --text-label: 17px;
  --text-body: 17px;
  --text-note: 15px;

  /* Place — every screen begins at the left edge of the logo. */
  --pad: 30px;
  --page: 1400px;

  /* Shape — a slide has right angles, what opens has 18px, what is pressed or
     written in is a pill. */
  --line: 2.5px;
  --radius: 18px;
  --radius-sm: 12px;
  --radius-xs: 6px;
  --radius-full: 9999px;

  /* Motion — an answer to a press. What pops swings a little past its place
     and is at rest within --pop-time. */
  --pop: linear(${POP.join(', ')});
  --pop-time: ${POP_MS / 1000}s;
}

@media (max-width: 760px) {
  :root {
    --text-body: 16px;
    --pad: 18px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  button,
  .button-primary,
  .button-secondary,
  .button-danger,
  .button-icon,
  .cta {
    transition: transform 100ms;
  }
  button:active,
  .button-primary:active,
  .button-secondary:active,
  .button-danger:active,
  .button-icon:active,
  .cta:active {
    transform: scale(0.97);
  }
}`

/** Same declarations, safe to splice into `html\`...\`` without escaping. */
export const designTokensCssRaw = raw(designTokensCss)
