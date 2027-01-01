import { html, raw } from 'hono/html'
import { noWaySeen } from '../share/words-switch'
import { designTokensCssRaw } from './design-tokens'

/** The styles every service page shares: the frame, type, controls and parts. */
export const pageStyle = html`<style>
  ${designTokensCssRaw} body {
    font: var(--text-body) / 1.85 var(--font-sans);
    margin: 0;
    color: var(--foreground);
    background: var(--background);
    /* Handles and deck IDs are long unbroken words on narrow screens. */
    overflow-wrap: anywhere;
    /* A short page still ends at the screen's bottom: the footer sits there. */
    display: flex;
    flex-direction: column;
    min-height: 100vh;
    min-height: 100dvh;
  }
  /* Every page begins where the logo does and is never set in the middle. */
  main {
    flex: 1 0 auto;
    box-sizing: border-box;
    width: 100%;
    max-width: calc(var(--page) + 2 * var(--pad));
    padding: 0 var(--pad) 64px;
  }
  /*
   * The page itself sits inside main, which a move to another page keeps:
   * only its children are replaced, so what differs per page (the width,
   * the reading line height) hangs on this element, not on main.
   */
  .page-reading {
    max-width: 720px;
    line-height: 1.9;
  }
  .page-narrow {
    max-width: 600px;
  }
  /* Headings and paragraphs set their own space; no browser default stays. */
  h1 {
    margin: 20px 0 16px;
    font: 800 var(--text-large) / 1.2 var(--font-head);
  }
  h2 {
    margin: 56px 0 16px;
    font: 800 var(--text-small) / 1.35 var(--font-head);
  }
  h3 {
    margin: 32px 0 8px;
    font: 700 var(--text-label) / 1.5 var(--font-head);
  }
  /* Japanese breaks between phrases where the browser can, not in a word. Where a
     word has to be broken, no line begins with the end of a sound (ー, ャ). */
  h1,
  h2,
  h3 {
    word-break: auto-phrase;
    line-break: strict;
  }
  /* Latin letters need less air between the lines, and stand closer together
     when they are large. */
  body:lang(en) {
    line-height: 1.65;
  }
  h1:lang(en) {
    letter-spacing: -0.014em;
  }
  p,
  ul,
  ol {
    margin: 0 0 16px;
  }
  .page > p,
  .page > section > p,
  .page form {
    max-width: 40em;
  }
  a {
    color: var(--foreground);
    text-decoration: underline;
  }
  /* The way back to the page that this one belongs to (F03-AC298), and the way on to
     another. Only a link inside a text is underlined at rest. */
  .back-link,
  .on-link {
    display: flex;
    box-sizing: border-box;
    width: fit-content;
    min-height: 44px;
    padding: calc((44px - 1.4em) / 2) 0;
    color: inherit;
    font: 700 var(--text-label) / 1.4 var(--font-head);
    text-decoration: none;
  }
  .back-link {
    margin-top: 16px;
  }
  .back-link:hover,
  .on-link:hover {
    text-decoration: underline;
  }
  /* The arrow: two sides of a turned square, in the middle of the first line. */
  .back-link::before,
  .on-link::after {
    content: '';
    flex: none;
    box-sizing: border-box;
    width: 0.66em;
    height: 0.66em;
    margin-top: 0.37em;
    border: solid currentColor;
    border-width: 0 0 2.6px 2.6px;
    transform: rotate(45deg);
  }
  .back-link::before {
    margin-inline: 0.14em 0.55em;
  }
  .on-link::after {
    margin-inline: 0.3em 0.14em;
    border-width: 2.6px 2.6px 0 0;
  }
  /* Download links, one under another; each is a 44px-tall target. */
  .download-links {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .download-links a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
  /*
   * A link on its own whose drawn box is shorter than 44px keeps its look and
   * gets a 44px-tall touch area, centred on it, from an invisible layer.
   */
  .tap-area {
    position: relative;
  }
  .tap-area::after {
    content: '';
    position: absolute;
    top: min(0px, calc(50% - 22px));
    bottom: min(0px, calc(50% - 22px));
    left: -4px;
    right: -4px;
  }
  :focus-visible {
    outline: 4px solid var(--ring);
    outline-offset: 3px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    background: var(--card);
  }
  th,
  td {
    text-align: left;
    padding: 8px;
    border-bottom: 1px solid var(--border);
    vertical-align: top;
  }
  code {
    overflow-wrap: anywhere;
    font-family: var(--font-mono);
    font-size: var(--text-note);
  }
  pre {
    background: var(--card);
    border: 1px solid var(--border);
    padding: 12px;
    overflow-x: auto;
  }
  pre code {
    overflow-wrap: normal;
  }
  form {
    margin: 16px 0;
  }
  button,
  input,
  textarea,
  select {
    font: inherit;
  }
  /* The fields of components/ui: one line, many lines, and a choice from a
     list. */
  .text-input {
    box-sizing: border-box;
    width: 100%;
    max-width: 28em;
    min-height: 52px;
    padding: 6px 20px;
    border: var(--line) solid var(--input);
    border-radius: 26px;
    background: var(--background);
    color: var(--foreground);
    font: var(--text-body) / 1.6 var(--font-sans);
  }
  :where(textarea).text-input {
    padding-block: 12px;
    border-radius: var(--radius);
  }
  /* A label sits above its field, a note under it. */
  label,
  .field-label {
    display: block;
    margin: 0 0 4px;
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.7;
  }
  label > input,
  label > textarea,
  label > select {
    display: block;
    margin-top: 4px;
    font-weight: 400;
  }
  .field-note {
    margin: 4px 0 0;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    line-height: 1.6;
  }
  /* A link to the help that stands alone: tall enough to press. */
  .help-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-size: var(--text-note);
  }
  form > p,
  form > label {
    margin-bottom: 20px;
  }
  /* The button that sends a form sits 24px under its last field. */
  form > button:last-child {
    margin-top: 4px;
  }
  form > .field-note + button,
  form > input + button {
    margin-top: 24px;
  }
  /* What is wrong with a field: its line turns red, and red words under it
     say what to do. */
  :is(input, textarea, select)[aria-invalid='true'],
  .prefixed-field:has([aria-invalid='true']) {
    border-color: var(--destructive);
  }
  .field-error {
    margin: 6px 0 0;
    color: var(--destructive);
    font-size: var(--text-note);
    font-weight: 700;
    line-height: 1.6;
  }
  /* The choices of components/ui. On or off at once: the dot goes to the
     right and turns yellow. */
  .switch {
    position: relative;
    flex: none;
    box-sizing: border-box;
    width: 58px;
    height: 34px;
    padding: 0;
    border: var(--line) solid var(--input);
    border-radius: var(--radius-full);
    background: var(--background);
    cursor: pointer;
  }
  .switch::before {
    content: '';
    position: absolute;
    top: 3.5px;
    left: 3.5px;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--foreground);
  }
  /* Tall enough to press: 44px. */
  .switch::after {
    content: '';
    position: absolute;
    inset: -8px -4px;
  }
  .switch[aria-checked='true'] {
    background: var(--foreground);
  }
  .switch[aria-checked='true']::before {
    translate: 24px 0;
    background: var(--on);
  }
  /* It takes no press until the answer, which shows only when that is slow. */
  .switch[aria-busy] {
    opacity: 0.5;
    cursor: progress;
    transition: opacity 0s 0.4s;
  }
  /* Before a form is sent: a box with a tick, or a ring with a dot. */
  .checkbox,
  .radio {
    display: inline-grid;
    place-content: center;
    appearance: none;
    flex: none;
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    margin: 0;
    border: var(--line) solid var(--input);
    border-radius: 9px;
    background: var(--background);
    cursor: pointer;
  }
  .radio {
    border-radius: 50%;
  }
  .checkbox:checked {
    background: var(--foreground);
  }
  /* The tick is two sides of a box: some pages load no picture of a style. */
  .checkbox:checked::before {
    content: '';
    box-sizing: border-box;
    width: 9px;
    height: 15px;
    border: solid var(--background);
    border-width: 0 3px 3px 0;
    border-radius: 1.5px;
    translate: 0 -2px;
    rotate: 45deg;
  }
  .radio:checked {
    background-image: radial-gradient(
      circle,
      var(--foreground) 6.5px,
      transparent 7px
    );
  }
  @media (prefers-reduced-motion: no-preference) {
    .switch {
      transition: background-color 0.12s;
    }
    .switch[aria-busy] {
      transition:
        background-color 0.12s,
        opacity 0.1s 0.4s;
    }
    .switch::before {
      transition:
        translate var(--pop-time) var(--pop),
        background-color 0.12s;
    }
  }
  /* Where the reader chose the colours, a background draws nothing. */
  @media (forced-colors: active) {
    .switch::before {
      background: ButtonText;
    }
    .switch[aria-checked='true'] {
      background: Highlight;
    }
    .switch[aria-checked='true']::before {
      background: HighlightText;
    }
    .checkbox,
    .radio {
      appearance: auto;
    }
    .checkbox:checked::before {
      content: none;
    }
  }
  .button-primary,
  .cta,
  .button-secondary,
  .site-header > noscript a,
  .site-header .account > a.sign-in,
  .button-danger {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    box-sizing: border-box;
    min-height: 44px;
    padding: 8px 18px;
    border: var(--line) solid var(--primary);
    border-radius: var(--radius-full);
    font: 700 var(--text-note) / 1.2 var(--font-head);
    text-align: center;
    text-decoration: none;
    cursor: pointer;
  }
  .button-primary,
  .cta {
    background: var(--primary);
    color: var(--primary-foreground);
  }
  /* The main thing to do here, and what stands beside it or beside a field,
     are as tall as a field. In a list or the viewer they keep to 44px. */
  .cta,
  form > .button-primary,
  form > .button-primary ~ .button-secondary,
  form > :is(p, div) > .button-primary,
  form > :is(p, div):has(> .button-primary) > .button-secondary,
  .block-actions > .button-secondary,
  .drop-source-form button {
    min-height: 52px;
    padding-inline: 26px;
    font-size: var(--text-label);
  }
  .button-secondary,
  .site-header > noscript a,
  .site-header .account > a.sign-in {
    background: var(--background);
    color: var(--foreground);
  }
  .button-danger {
    border-color: var(--destructive);
    background: var(--background);
    color: var(--destructive);
  }
  /* Where a finger presses, a hover would stay on after the press. */
  @media (hover: hover) {
    .button-primary:hover,
    .cta:hover {
      background: var(--primary-hover);
    }
    .button-secondary:hover,
    .site-header > noscript a:hover,
    .site-header .account > a.sign-in:hover {
      background: var(--primary);
      color: var(--primary-foreground);
    }
    .button-danger:hover {
      background: var(--destructive);
      color: var(--destructive-foreground);
    }
  }
  .button-primary:disabled,
  .button-secondary:disabled,
  .picture-pick:has(> input:disabled) {
    border-color: var(--secondary);
    background: var(--secondary);
    color: var(--disabled-foreground);
    opacity: 1;
    cursor: not-allowed;
  }
  /* What cannot be undone says so in red before it can be pressed, too (F03-AC297). */
  .button-danger:disabled {
    border-color: color-mix(in srgb, var(--destructive) 45%, var(--background));
    background: var(--background);
    color: color-mix(in srgb, var(--destructive) 72%, var(--background));
    opacity: 1;
    cursor: not-allowed;
  }
  /* The heading over it. */
  .danger-title {
    color: var(--destructive);
  }
  .site-header {
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    min-height: 68px;
    padding: 12px var(--pad);
    background: var(--background);
    color: var(--foreground);
    font-size: var(--text-note);
    line-height: 1.7;
  }
  /* All that the rest of the header leaves. */
  .site-header .brand-room {
    flex: 1 1 0;
    min-width: 0;
  }
  .site-header .brand {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    text-decoration: none;
    vertical-align: top;
  }
  /* 36px tall, or 30px up to 760px. */
  .site-header .brand .logo {
    display: block;
    flex: none;
    width: 239px;
    height: auto;
  }
  .site-header :is(.to-upload, .bell, .language, .language-row) svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* The way back to the words that a page came from (F50-AC302). It is seen as soon as
     any of the page is in the language of its reader, and stays once it was pressed.
     What stands beside it does not move for it. */
  .site-header .words {
    flex: none;
  }
  ${raw(noWaySeen(''))} {
    display: none;
  }
  @media (scripting: none) {
    .site-header .words {
      display: none;
    }
  }
  .site-header .to-upload {
    flex: none;
  }
  .site-header .to-upload svg {
    width: 21px;
    height: 21px;
    margin: -2px -1px 0 -4px;
    stroke-width: 3.4;
  }
  /* A globe, and beside it the name of the language on screen. */
  .site-header .language {
    flex: none;
  }
  /* Who is signed in has them in the menu of their account. The place stays: the
     router looks for the regions of a page, and moves the focus by them. */
  .site-header:has(> .account[data-who='member']) > .language > .menu {
    display: none;
  }
  .site-header .language summary {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 10px;
    border-radius: var(--radius-full);
    font: 700 var(--text-note) / 1.2 var(--font-head);
    list-style: none;
    cursor: pointer;
  }
  .site-header .language summary svg {
    width: 28px;
    height: 28px;
    stroke-width: 2.6;
  }
  .site-header .language .menu-items,
  .site-header .language-choices {
    margin: 0;
    list-style: none;
  }
  .site-header .language-choices {
    padding: 0;
  }
  /* Of the logo, the language and the way to upload only the marks show; their names
     are still read out. 22px are between one mark and the next, as they are seen
     (F03-AC276). Of these the globe and the bell have 11px at each side within the 44px
     that take a press. */
  @media (max-width: 760px) {
    .site-header {
      position: relative;
      gap: 0;
    }
    .site-header .brand {
      width: 44px;
      overflow: hidden;
    }
    .site-header .words {
      margin-right: 1px;
    }
    .site-header .language summary {
      width: 44px;
      justify-content: center;
      padding: 0;
    }
    .site-header .language summary span {
      display: none;
    }
    /* It hangs from the right end of the header, not from the globe, which is
       too far to the left for it on a narrow phone. */
    .site-header .language .menu {
      position: static;
    }
    .site-header .language .menu-items {
      top: 60px;
      right: var(--pad);
    }
    .site-header .brand .logo {
      width: 199px;
    }
    .site-header .to-upload {
      position: relative;
      width: 44px;
      margin-inline: 11px;
      padding: 0;
    }
    .site-header .to-upload svg {
      margin: -1px 0 0;
    }
    .site-header .to-upload span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
  }
  /* Holds its height while empty, so the header does not move when filled. */
  .site-header .account {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  /* And the width of the wider of the two, the way to sign in, or what stands
     before it would move once it is known who is here. */
  @media (scripting: enabled) {
    .site-header .account {
      justify-content: flex-end;
      min-width: 104px;
    }
  }
  /* The page has what either sees, and this browser tells which of them it is. */
  .site-header .account:not([data-who='guest']) > .sign-in,
  .site-header .account:not([data-who='member']) > :is(.bell, .menu) {
    display: none;
  }
  /* On a phone the way to sign in is as wide as the bell and the face together are to
     the eye. */
  @media (max-width: 760px) {
    .site-header .account {
      gap: 7px;
    }
    .site-header > noscript a,
    .site-header .account > a.sign-in {
      min-width: 80px;
      padding-inline: 7px;
    }
    .site-header > noscript {
      margin-left: 11px;
    }
  }
  @media (scripting: enabled) and (max-width: 760px) {
    .site-header .account {
      min-width: 91px;
    }
  }
  /* The circle is 36px to the eye; the area that takes a press is 44px. */
  .button-icon,
  .site-header .bell,
  .site-header .avatar {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--foreground);
    text-decoration: none;
    cursor: pointer;
  }
  .button-icon > span,
  .site-header .bell > span,
  .site-header .avatar > span {
    position: relative;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font-weight: 700;
    font-family: var(--font-head);
    font-size: var(--text-note);
    line-height: 1.2;
    text-transform: uppercase;
  }
  .site-header .bell > span {
    background: none;
  }
  .site-header .bell svg {
    width: 28px;
    height: 28px;
    stroke-width: 2.6;
  }
  .site-header .bell .unread-dot {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 10px;
    height: 10px;
    margin: 0;
  }
  /* The circle, not the area around it, ends where the page does. */
  .site-header .avatar {
    list-style: none;
    margin-right: -4px;
  }
  .site-header .avatar > span {
    overflow: hidden;
    background: var(--foreground);
    color: var(--background);
    font-size: var(--text-label);
  }
  .site-header .avatar > span::before {
    content: attr(data-letter);
  }
  /* Their picture covers the initial, which stays if there is none or it fails. */
  .site-header .avatar img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .site-header .avatar img:not([src]) {
    display: none;
  }
  .site-header summary::-webkit-details-marker {
    display: none;
  }
  .site-header .menu {
    position: relative;
  }
  .site-header .menu-items {
    position: absolute;
    right: 0;
    top: 48px;
    z-index: 10;
    box-sizing: border-box;
    min-width: 200px;
    max-height: calc(100svh - 72px);
    padding: 6px;
    overflow-y: auto;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--card);
  }
  .site-header .menu-items :is(a, summary, li > span) {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: 700 var(--text-note) / 1.4 var(--font-head);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }
  /* What is for the service as a whole, apart from the places of the reader. */
  .site-header .menu-tail {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--border);
  }
  /* The globe of the header, as wide as leaves the name over those that unfold. */
  .site-header .language-row summary {
    gap: 7px;
    list-style: none;
  }
  .site-header .language-row svg {
    width: 21px;
    height: 21px;
    margin-left: -2px;
    stroke-width: 3.2;
  }
  .site-header .language-row summary::after {
    content: '';
    width: 7px;
    height: 7px;
    margin: -4px 4px 0 auto;
    border: solid currentColor;
    border-width: 0 2.6px 2.6px 0;
    rotate: 45deg;
  }
  .site-header .language-row details[open] > summary::after {
    margin-top: 4px;
    rotate: 225deg;
  }
  /* Each name in the face of the device: an English page would load the Japanese
     file for the word 日本語, and the service has none for other scripts. */
  .site-header .menu-items li > :is(a, span) {
    padding-left: 38px;
    font-family: var(--font-sans);
  }
  .site-header .menu-items li > span {
    background: var(--secondary);
    cursor: default;
  }
  .site-header .menu-items li > span::before {
    content: '';
    width: 7px;
    height: 14px;
    margin: -4px 14px 0 -21px;
    border: solid currentColor;
    border-width: 0 2.6px 2.6px 0;
    rotate: 45deg;
  }
  .site-header .menu-items [hidden] {
    display: none;
  }
  /* Where a finger presses, a hover would stay on the row that unfolds. */
  @media (hover: hover) {
    .site-header .menu-items :is(a, summary):hover {
      background: var(--secondary);
    }
  }
  /* Links in a row, and in a second where they do not fit. The icon ends the
     first, and never stands in a line alone. */
  .site-footer {
    display: flex;
    gap: 0 20px;
    margin-top: 24px;
    padding: 24px var(--pad);
    font: 700 var(--text-note) / 1.7 var(--font-head);
  }
  .site-footer nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0 20px;
    min-width: 0;
  }
  .site-footer a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    text-decoration: none;
  }
  .site-footer a:hover {
    text-decoration: underline;
  }
  /* The icon alone: a 44px square to press, which stands as far from the words
     and from the edge as what is drawn in it; no underline on a mark. */
  .site-footer a.github-link {
    flex: none;
    align-self: flex-start;
    justify-content: center;
    min-width: 44px;
    margin-inline: -12px;
  }
  .site-footer a.github-link:hover {
    text-decoration: none;
  }
  @media (max-width: 760px) {
    .site-footer,
    .site-footer nav {
      column-gap: 14px;
    }
  }
  .card-title {
    font-weight: 700;
    font-family: var(--font-head);
    font-size: var(--text-body);
    color: inherit;
    overflow-wrap: anywhere;
  }
  .settings-rows {
    list-style: none;
    padding: 0;
    display: grid;
  }
  .unread-dot {
    grid-row: 1 / span 2;
    align-self: start;
    width: 8px;
    height: 8px;
    margin-top: 0.55em;
    border-radius: var(--radius-full);
    background: var(--destructive);
  }
  @keyframes unread-pop {
    0% {
      transform: scale(0);
    }
    70% {
      transform: scale(1.4);
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .unread-dot {
      animation: unread-pop 300ms var(--pop);
    }
  }
  .settings-rows {
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 16px;
  }
  .settings-rows li,
  .settings-rows form {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
  }
  .settings-rows li {
    padding: 12px 0;
    border-bottom: 1px solid var(--border);
  }
  .settings-rows form {
    margin: 0;
    row-gap: 6px;
  }
  @media (max-width: 600px) {
    .agent-name {
      grid-column: 1 / -1;
    }
  }
  /* A setting that is on or off: its words, which can be pressed too, and the
     switch at the right end. */
  .preference-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .preference-list > li {
    border-bottom: 1px solid var(--border);
  }
  .preference-list > li:last-child {
    border-bottom: 0;
  }
  .preference > form {
    display: flex;
    align-items: center;
    gap: 18px;
    margin: 0;
  }
  .preference label {
    display: flex;
    flex: 1;
    align-items: center;
    box-sizing: border-box;
    min-height: 62px;
    margin: 0;
    padding: 12px 0;
    font: 400 var(--text-body) / 1.6 var(--font-sans);
    cursor: pointer;
  }
  .preference > form > .switch {
    margin: 0;
  }
  .preference > [role='alert'] {
    margin: 0 0 12px;
    color: var(--destructive);
    font-size: var(--text-note);
    font-weight: 700;
  }
  .profile h1,
  .card-meta {
    overflow-wrap: anywhere;
  }
  .follow-form {
    margin: 0;
  }
  /*
   * The modal that asks a reader who is not signed in to sign in, and the
   * one that shows the address a link leads to before it is followed. Each
   * is a plain panel over the page; no color of its own, no shape cut out.
   */
  .login-prompt,
  .link-check {
    position: fixed;
    inset: 0;
    z-index: 100;
    display: grid;
    place-items: center;
    padding: 16px;
    box-sizing: border-box;
    background: color-mix(in srgb, var(--foreground) 60%, transparent);
  }
  dialog.login-prompt:not([open]),
  dialog.link-check:not([open]) {
    display: none;
  }
  dialog.login-prompt:modal,
  dialog.link-check {
    margin: 0;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    border: 0;
  }
  dialog.login-prompt:modal {
    color: inherit;
  }
  dialog.login-prompt::backdrop,
  dialog.link-check::backdrop {
    background: transparent;
  }
  body:has(dialog.login-prompt[open], dialog.link-check[open]) {
    overflow: hidden;
  }
  .login-prompt-panel,
  .link-check-panel {
    box-sizing: border-box;
    width: min(100%, 440px);
    max-height: 100%;
    overflow-y: auto;
    padding: 22px 24px;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--card);
    color: var(--card-foreground);
  }
  .login-prompt-panel h2,
  .link-check-panel h2 {
    margin: 0 0 12px;
    /* A long Japanese title breaks into even lines, not mid-phrase. */
    text-wrap: balance;
  }
  .login-prompt-panel p,
  .link-check-panel p {
    margin: 0 0 20px;
  }
  /* The whole address, wrapped anywhere: it is checked, not read as words. */
  .link-check-panel .link-check-url {
    padding: 8px 12px;
    border-radius: var(--radius);
    background: var(--muted);
    font-family: var(--font-mono);
    font-size: var(--text-note);
    line-height: 1.6;
    overflow-wrap: anywhere;
    word-break: break-all;
  }
  .login-prompt-actions,
  .link-check-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
  }
  /* Over the row's stretched link, so the button takes its own presses. */
  .people-list .follow-form {
    position: relative;
    z-index: 1;
  }
  /* Whom one follows is yellow, on every screen. */
  button.following,
  .follow-form button[aria-pressed='true'] {
    background: var(--on);
    color: var(--foreground);
  }
  /*
   * Pressing "following" unfollows; hover and focus say so before the press.
   * Both labels share one grid cell, so the button keeps the width of the
   * longer one and the pointer never falls off it when the label changes.
   */
  button.following {
    display: inline-grid;
  }
  button.following .state,
  button.following .act {
    grid-area: 1 / 1;
  }
  button.following .act,
  button.following:hover .state,
  button.following:focus-visible .state {
    visibility: hidden;
  }
  button.following:hover .act,
  button.following:focus-visible .act {
    visibility: visible;
  }
  button.following:hover,
  button.following:focus-visible {
    border-color: var(--destructive);
    color: var(--destructive);
    background: var(--background);
  }
  /* Who it is, as large as the page allows (F21-AC70): the face, and beside it the
     name in one line (poster-style.ts). What else there is to say is under that. */
  .profile > .profile-head {
    --face: clamp(84px, 14.8vw, 190px);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: 6px clamp(16px, 2.7vw, 34px);
    margin: 14px 0 0;
  }
  .profile .portrait {
    position: relative;
    grid-row: span 2;
    width: var(--face);
    height: var(--face);
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
  }
  .profile .profile-name > * {
    --least: 26px;
    --most: min(20svh, 150px);
  }
  .profile-about {
    grid-column: 2;
    align-self: start;
    min-width: 0;
  }
  .profile > .profile-head > .profile-action {
    grid-area: 1 / 3 / span 2;
    margin: 0;
  }
  @media (max-width: 760px) {
    .profile > .profile-head {
      grid-template-columns: auto minmax(0, 1fr);
    }
    .profile .portrait {
      grid-row: 1;
    }
    .profile .profile-name {
      align-self: center;
    }
    .profile .profile-name > * {
      --most: 64px;
    }
    .profile-about,
    .profile > .profile-head > .profile-action {
      grid-area: auto / 1 / auto / -1;
    }
    /* The buttons stand at the left, so the ⋯ menu opens rightward and stays on
       the screen. */
    .profile-menu .menu-items {
      right: auto;
      left: 0;
    }
  }
  /* The picture covers the initial, which stays if it cannot be read. */
  .profile .portrait-image {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* The picture beside the name and facts; the button at the far right. */
  .profile-head {
    display: flex;
    align-items: flex-start;
    gap: 24px;
    margin-top: 40px;
  }
  .profile-action {
    flex: none;
    align-self: center;
    margin-left: auto;
  }
  /* Follow, then the ⋯ menu, which hangs from these on a phone; a refused follow
     keeps its note under it. */
  .profile-buttons {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .follow-refused {
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }
  .follow-refused .field-note {
    margin-top: 8px;
  }
  @media (max-width: 599px) {
    .follow-refused {
      align-items: flex-start;
    }
  }
  @media (max-width: 599px) {
    .profile-head {
      flex-direction: column;
      gap: 16px;
    }
    .profile-action {
      align-self: flex-start;
      margin-left: 0;
    }
  }
  .profile .portrait-initial {
    display: grid;
    place-items: center;
    font: 800 calc(0.42 * var(--face)) / 1 var(--font-head);
  }
  .profile .profile-bio {
    margin: 0;
    max-width: 60ch;
    overflow-wrap: anywhere;
    /* The author's own line breaks stay. */
    white-space: pre-line;
  }
  /* Where else they are, one after the other, each line as tall as a press. */
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0 22px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .facts > li {
    display: flex;
    align-items: center;
    min-height: 44px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .card-meta,
  .empty {
    color: var(--muted-foreground);
    font-size: var(--text-note);
    margin: 8px 0 0;
  }
  /* Tabs that change what is under them (components/ui/tabs): the chosen one has a line
     of 4px under it, as wide as its word. */
  .tabs {
    display: flex;
    gap: 14px;
  }
  /* Its word begins where the words under it do. */
  .tabs > :first-child {
    margin-left: -6px;
  }
  .tabs > [role='tab'] {
    position: relative;
    min-width: 44px;
    height: 44px;
    min-height: 0;
    padding: 0 6px;
    border: 0;
    border-radius: 0;
    background: none;
    color: var(--muted-foreground);
    font: 700 var(--text-label) / 1.4 var(--font-head);
    white-space: nowrap;
    cursor: pointer;
  }
  .tabs > [aria-selected='true'] {
    color: inherit;
  }
  .tabs > [aria-selected='true']::after {
    content: '';
    position: absolute;
    inset: auto 6px 2px;
    height: 4px;
    background: currentColor;
  }
  /*
   * The switch between a profile's slides and its lists, each with its count.
   * The tabs stay on one row: where they are wider than the page, the row
   * alone slides sideways, and the page does not.
   */
  .profile-tabs {
    display: flex;
    flex-wrap: nowrap;
    gap: 0 24px;
    margin: 24px 0 36px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: thin;
  }
  .profile-tabs a {
    flex: none;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    padding: 0 4px;
    border-bottom: 4px solid transparent;
    color: var(--muted-foreground);
    font: 700 var(--text-label) / 1.4 var(--font-head);
    text-decoration: none;
  }
  /* The row slides sideways, so it would cut an outline outside the tab. */
  .profile-tabs a:focus-visible {
    outline-offset: -4px;
  }
  .profile-tabs a[aria-current='page'] {
    border-bottom-color: var(--foreground);
    color: var(--foreground);
  }
  .profile-tabs .count {
    color: var(--muted-foreground);
    font-size: var(--text-note);
    font-weight: 400;
  }
  .people-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  /* The name's link is stretched over the row, so the whole row opens it. */
  .people-list li {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    padding: 14px 0;
    border-bottom: 1px solid var(--border);
  }
  .person-face {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 48px;
    height: 48px;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font-weight: 700;
    font-family: var(--font-head);
    overflow: hidden;
  }
  .person-face img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .person-names {
    flex: 1 1 120px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .person-name {
    color: var(--foreground);
    font-weight: 700;
    font-family: var(--font-head);
    text-decoration: none;
  }
  .person-name::after {
    content: '';
    position: absolute;
    inset: 0;
  }
  .people-list li:hover .person-name {
    text-decoration: underline;
  }
  .follows-you {
    display: inline-block;
    margin-left: 8px;
    padding: 2px 10px;
    border-radius: var(--radius-full);
    background: var(--secondary);
    color: var(--foreground);
    font: 700 var(--text-note) / 1.6 var(--font-head);
  }
  .person-handle {
    display: block;
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  .people-none {
    color: var(--muted-foreground);
  }
  .people-pages {
    display: flex;
    gap: 24px;
    margin-top: 16px;
  }
  .people-pages a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
  /* A profile's citations: the cover, then who and what, then the day. */

  .admin-badge {
    display: inline-flex;
    align-items: center;
    vertical-align: -2px;
    color: var(--muted-foreground);
  }

  .citation-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .citation-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    padding: 16px 0;
    border-bottom: 1px solid var(--border);
  }
  .citation-cover {
    flex: none;
    width: 160px;
    max-width: 100%;
  }
  .citation-cover .deck-cover {
    margin-bottom: 0;
  }
  .citation-body {
    flex: 1 1 280px;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .citation-deck,
  .citation-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    margin: 0;
  }
  .citation-deck {
    font-size: var(--text-note);
  }
  .citation-deck a {
    color: var(--foreground);
    text-decoration: none;
  }
  .citation-deck .citation-title {
    font-weight: 700;
    font-family: var(--font-head);
  }
  .citation-deck a:hover {
    text-decoration: underline;
  }
  .citation-face {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font-size: 11px;
    font-weight: 700;
    font-family: var(--font-head);
  }
  .citation-line {
    margin-top: 8px;
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  /* Cards wrap and never run sideways: 2 across on a phone, 3 or 4 wider. */
  .deck-grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px 16px;
  }
  @media (min-width: 760px) {
    .deck-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 24px;
    }
    .deck-grid-4 {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  .deck-card {
    min-width: 0;
    background: none;
    border: 0;
    padding: 0;
  }
  .compact-slide {
    display: block;
  }
  .deck-cover > img[data-preview-image] {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: var(--background);
  }
  .deck-cover > img[data-preview-image][hidden] {
    display: none;
  }
  .deck-cover {
    position: relative;
    display: block;
    aspect-ratio: 16 / 9;
    margin-bottom: 8px;
    background: var(--stage);
    overflow: hidden;
  }
  /*
   * A white first slide on the white page has no visible edge. A faint line
   * drawn over the cover (not a border, so the 16:9 box does not change)
   * marks it.
   */
  .deck-cover::after {
    content: '';
    position: absolute;
    inset: 0;
    box-shadow: inset 0 0 0 1.5px var(--border);
    pointer-events: none;
  }
  @media (forced-colors: active) {
    .deck-cover::after {
      box-shadow: none;
      outline: 1px solid CanvasText;
      outline-offset: -1px;
    }
  }
  /* The lower layer: the name, shown until the image covers it. */
  .deck-cover-name {
    position: absolute;
    inset: 0;
    display: -webkit-box;
    box-sizing: border-box;
    margin: auto;
    height: fit-content;
    padding: 0 12px;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    color: var(--primary-foreground);
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.5;
    text-align: center;
  }
  /* Under an image the name is not read, so no file is fetched for it. */
  .deck-cover:has(> img:not([hidden])) > .deck-cover-name {
    font-family: var(--font-sans);
  }
  /*
   * An external cover holds its name until the image shows. The image covers
   * the name once it loads; a failed image (hidden by the script) gives the
   * name back. Without script, the name is repeated inside noscript, which
   * is not a direct child and so is not held.
   */
  .deck-cover[data-hold-name] > .deck-cover-name {
    visibility: hidden;
  }
  .deck-cover[data-hold-name]:has(> img[data-cover][hidden])
    > .deck-cover-name {
    visibility: visible;
  }
  /* What stands there while the image is on its way is in cover-wait.css. Without
     script a failed image cannot be seen, so the name stays shown. */
  @media (scripting: none) {
    .deck-cover[data-hold-name] > .deck-cover-name {
      visibility: visible;
    }
  }
  .deck-cover img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .deck-cover img[hidden] {
    display: none;
  }
  .deck-card .card-title {
    display: block;
    min-height: 44px;
    font-size: var(--text-body);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.5;
    text-decoration: none;
  }
  .citation-row[data-translation-slug] .citation-title {
    flex-basis: 100%;
    height: 3em;
    line-height: 1.5;
  }
  .citation-row[data-translation-slug] .citation-title,
  .deck-card .deck-name {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .deck-card[data-translation-slug] .deck-name {
    height: 3em;
  }
  .deck-card .card-meta {
    overflow-wrap: anywhere;
    margin: 4px 0 0;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    font-weight: 400;
    line-height: 1.6;
  }
  .card-author {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    font: 700 var(--text-note) / 1.6 var(--font-head);
  }
  .card-author-face {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
    width: 20px;
    height: 20px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font-size: 11px;
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1;
  }
  .card-author-face img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .card-author-face img[hidden] {
    display: none;
  }
  .deck-card .card-meta a {
    color: inherit;
  }
  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    padding: 0;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  /*
   * Where slides are put: a frame with the right angles and the dashed line of
   * a slide that is not here yet, and under it the way to add one by its URL.
   */
  .drop-zone {
    margin: 40px 0 0;
  }
  .drop-frame {
    position: relative;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 10px;
    box-sizing: border-box;
    padding: 24px;
    border: 3px dashed var(--dash);
    background: var(--zone);
    text-align: center;
  }
  .drop-zone-large .drop-frame {
    min-height: clamp(290px, 48vh, 460px);
  }
  h1 + .drop-zone {
    margin-top: 24px;
  }
  .drop-frame > * {
    margin: 0;
  }
  .drop-mark {
    width: 44px;
    height: 44px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  :is(.drop-zone-large, .home-drop) .drop-mark {
    width: 64px;
    height: 64px;
    stroke-width: 2.2;
  }
  .drop-zone:is([data-busy], [data-picked]) .drop-mark {
    display: none;
  }
  .drop-frame .button-primary {
    width: auto;
  }
  .drop-title {
    max-width: 40em;
    font-size: var(--text-label);
    font-weight: 800;
    font-family: var(--font-head);
    line-height: 1.5;
  }
  :is(.drop-zone-large, .home-drop) .drop-title {
    font-size: var(--text-small);
  }
  .drop-or,
  .drop-note,
  .drop-status {
    max-width: 40em;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    line-height: 1.7;
    overflow-wrap: anywhere;
  }
  .drop-refusal {
    max-width: 40em;
    color: var(--destructive);
    font-size: var(--text-note);
    font-weight: 700;
    line-height: 1.6;
    overflow-wrap: anywhere;
    text-wrap: balance;
    word-break: auto-phrase;
  }
  .drop-refusal .help-link {
    display: flex;
    justify-content: center;
  }
  /* What cannot be dragged is not asked for. */
  @media (hover: none) and (pointer: coarse) {
    .drop-title[data-by-mouse],
    .drop-or {
      display: none;
    }
  }
  /* A file is held over the frame, is being received, or is kept for a
     sign-in: the slide is as good as here, and the line is solid. */
  .drop-zone:is([data-over], [data-busy], [data-picked]) .drop-frame,
  .home-drop .drop-frame {
    border-style: solid;
    border-color: var(--foreground);
    background: var(--background);
  }
  /* While a file is held over the frame, this lies over what is in it, so the
     frame keeps its size. */
  .drop-over {
    position: absolute;
    inset: 0;
    display: grid;
    align-content: center;
    justify-items: center;
    gap: 10px;
    background: var(--background);
  }
  .drop-over > * {
    margin: 0;
  }
  /* A file over the top page: the frame of /upload comes over all of it. */
  .home-drop {
    position: fixed;
    inset: 0;
    z-index: 100;
    box-sizing: border-box;
    padding: var(--pad);
    background: color-mix(in srgb, var(--background) 80%, transparent);
  }
  .home-drop[hidden] {
    display: none;
  }
  .home-drop .drop-frame {
    height: 100%;
  }
  .drop-picked {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 12px;
  }
  /* The script hides parts of the frame; a button's own display would win. */
  .drop-zone [hidden] {
    display: none;
  }
  .drop-picked .drop-file {
    flex-basis: 100%;
    margin: 0;
    font-weight: 700;
    font-family: var(--font-head);
    overflow-wrap: anywhere;
  }
  .page .drop-zone .drop-source-form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    max-width: none;
    margin: 24px 0 0;
  }
  .drop-zone .drop-source-form > :is(label, button) {
    margin: 0;
  }
  .drop-source-form input {
    flex: 1 1 260px;
    max-width: none;
  }
  .drop-source-form [role='alert'] {
    flex-basis: 100%;
    margin: 0;
    color: var(--destructive);
    font-size: var(--text-note);
    font-weight: 700;
    line-height: 1.6;
  }
  .help-registration-image {
    display: block;
    max-width: 100%;
    height: auto;
  }
  .progress {
    appearance: none;
    border: 0;
    width: 100%;
    height: 14px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
  }
  .progress::-webkit-progress-bar {
    background: var(--secondary);
  }
  .progress::-webkit-progress-value {
    background: var(--foreground);
    transition: width 0.2s;
  }
  .progress::-moz-progress-bar {
    background: var(--foreground);
  }
  .drop-frame .progress {
    max-width: 28em;
  }
  button:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .empty-state {
    color: var(--foreground);
  }
  .empty-state p {
    margin: 0 0 16px;
    color: var(--foreground);
    font-size: var(--text-body);
    font-weight: 400;
    line-height: 1.8;
  }
  .empty-state p:last-child {
    margin-bottom: 0;
  }
  .narrow {
    max-width: 600px;
  }
  /*
   * A menu of actions behind a button: the viewer's share and ⋯ menus, and
   * the ⋯ menu of a profile.
   */
  .action-menu {
    position: relative;
  }
  .action-menu > summary {
    list-style: none;
  }
  .action-menu > summary::-webkit-details-marker {
    display: none;
  }
  .action-menu > summary.button-icon {
    font-size: 18px;
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1;
  }
  .action-menu .menu-items {
    position: absolute;
    right: 0;
    top: 48px;
    z-index: 10;
    min-width: 14em;
    padding: 6px;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--card);
  }
  .action-menu .menu-items a,
  .action-menu .menu-items button {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: 700 var(--text-note) / 1.4 var(--font-head);
    text-align: left;
    text-decoration: none;
    white-space: nowrap;
    cursor: pointer;
  }
  .action-menu .menu-items a:hover,
  .action-menu .menu-items a:focus-visible,
  .action-menu .menu-items button:hover {
    background: var(--secondary);
  }
  .action-menu .menu-items input {
    display: block;
    width: 100%;
    max-width: none;
    margin-bottom: 4px;
    font-family: var(--font-mono);
    font-size: var(--text-note);
  }
  /* An item waiting for what makes it usable, and a field shown on need. */
  .action-menu .menu-items [hidden] {
    display: none;
  }
  /* On a phone a menu hangs from what its button stands in, from the left edge
     and no wider, so that it stays on the screen; a long item wraps. */
  @media (max-width: 599px) {
    .action-menu {
      position: static;
    }
    .action-menu .menu-items {
      top: calc(100% + 4px);
      right: auto;
      left: 0;
      box-sizing: border-box;
      max-width: 100%;
    }
    .action-menu .menu-items a,
    .action-menu .menu-items button {
      white-space: normal;
    }
  }
  /*
   * A menu of components/ui/dropdown-menu, over everything else. Its script puts it
   * by its button, and counts on items of 44px (dropdown-menu-client.ts).
   */
  .dropdown-menu:popover-open {
    position: fixed;
    inset: auto;
    box-sizing: border-box;
    min-width: 10em;
    max-width: calc(100vw - 2 * var(--pad));
    margin: 0;
    padding: 6px;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--card);
    color: var(--foreground);
  }
  .dropdown-menu > button {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    min-height: 44px;
    padding: 8px 12px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: 700 var(--text-note) / 1.4 var(--font-head);
    text-align: start;
    white-space: nowrap;
    cursor: pointer;
  }
  .dropdown-menu > button:is(:hover, :focus-visible) {
    background: var(--secondary);
  }
  .dropdown-menu > [data-variant='destructive'] {
    color: var(--destructive);
  }
  .menu-mark {
    flex: none;
    width: 20px;
    height: 20px;
    margin-right: 11px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* A marker drawn over the words in the slide's colour (F48-AC161). */
  .marker {
    padding: 0.14em 0.32em 0.18em;
    margin-inline: -0.32em;
    -webkit-box-decoration-break: clone;
    box-decoration-break: clone;
  }
  .marker[data-marked],
  [aria-pressed='true'] > .marker {
    background: var(--slide-colour);
    color: var(--foreground);
  }
  /* What a button is for, and its key, to the left of it (components/ui/tooltip). Only
     where one can point at something without pressing it. */
  .tooltip {
    display: none;
  }
  @media (hover: hover) and (pointer: fine) {
    /* Along the lower edge: beside the button of the note, the row of the pages ends
       right above it. */
    .tooltip {
      position: absolute;
      right: calc(100% + 10px);
      bottom: -2px;
      display: flex;
      align-items: center;
      gap: 12px;
      box-sizing: border-box;
      height: 34px;
      padding: 0 17px;
      border-radius: var(--radius-full);
      background: var(--primary);
      color: var(--primary-foreground);
      font: 700 var(--text-note) / 1 var(--font-head);
      white-space: nowrap;
      visibility: hidden;
      opacity: 0;
      transform: translateX(8px);
      transition:
        opacity 0.1s,
        transform 0.16s ease-out;
      pointer-events: none;
    }
    .tooltip:has(> kbd:not([hidden])) {
      padding-right: 6px;
    }
    .tooltip > kbd:not([hidden]) {
      display: grid;
      place-items: center;
      box-sizing: border-box;
      min-width: 24px;
      height: 24px;
      padding: 0 7px;
      border-radius: 7px;
      background: var(--background);
      color: var(--foreground);
      font: inherit;
      font-weight: 800;
    }
    :is(:hover, :focus-visible) > .tooltip {
      visibility: visible;
      opacity: 1;
      transform: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tooltip {
      transition: none;
    }
  }
  .note-undo-toast:not([hidden]) {
    position: fixed;
    z-index: 100;
    bottom: calc(80px + env(safe-area-inset-bottom));
    left: 50%;
    transform: translateX(-50%);
    box-sizing: border-box;
    width: max-content;
    max-width: calc(100% - 24px);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 14px;
    min-height: 48px;
    padding: 2px 22px;
    border-radius: var(--radius-full);
    background: var(--primary);
    color: var(--primary-foreground);
    font: 700 var(--text-note) / 1.4 var(--font-head);
  }
  .note-undo-toast button {
    min-height: 44px;
    background: transparent;
    color: inherit;
    border: 0;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }
  /* At the limit; also past it for a note that predates the limit. */
  .note-count-full {
    color: var(--destructive);
    font-weight: 700;
  }
  /* The question before blocking someone: one column, at most 480px. */
  .block-confirm {
    max-width: 600px;
  }
  .block-person {
    display: flex;
    align-items: center;
    gap: 16px;
    margin: 24px 0;
  }
  .block-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    margin: 32px 0 24px;
  }
  .block-actions form,
  .block-actions button {
    margin: 0;
  }
  .field-label {
    display: block;
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.7;
  }
  .notice-success,
  .notice-warning,
  .notice-danger {
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    padding: 10px 18px;
    background: var(--foreground);
    color: var(--background);
  }
  .notice-danger {
    border-color: var(--destructive);
    background: var(--background);
    color: var(--destructive);
  }
  :is(.notice-success, .notice-warning) .button-secondary {
    border-color: var(--background);
  }
  .notice-danger.field-error {
    border: 0;
    padding: 0;
    background: none;
  }
  :is(.notice-success, .notice-warning, .notice-danger) a:not([class]) {
    color: inherit;
  }
  /* A notice of several paragraphs, a list or a button. */
  .notice-stack {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
    margin: 16px 0;
  }
  .notice-stack > p,
  .notice-stack > ul {
    margin: 0;
  }
  .notice-stack > ul {
    padding-left: 1.5em;
    list-style: disc;
  }
  .preserve-lines {
    white-space: pre-wrap;
  }
  .error-block {
    margin-top: 40px;
  }
  /*
   * An address that leads nowhere (F03-AC261): the mark as large as the window
   * lets it be, cut where the window ends, and the words on the sheet between its
   * discs. The sheet is 16 units wide and 9 high, and each disc 9 from its middle
   * to its edge. On a wide screen the lower one goes on under the footer.
   */
  main:has(.dead-end),
  .page:has(> .dead-end) {
    display: grid;
    max-width: none;
    padding: 0;
  }
  .dead-end {
    container-type: size;
    display: grid;
    /* Not as large as the mark, which goes past it on every side. */
    grid-template: 100% / 100%;
    min-height: 540px;
    overflow: clip;
    place-items: center;
  }
  .dead-end-mark {
    --unit: max(26px, min(3cqw, 100cqh / 15.5));
    position: relative;
    display: grid;
    place-items: center;
    width: calc(34 * var(--unit));
    height: calc(27 * var(--unit));
  }
  .dead-end-mark > svg {
    position: absolute;
    inset: 0;
    fill: currentColor;
  }
  .dead-end-sheet {
    position: relative;
    box-sizing: border-box;
    display: grid;
    align-content: center;
    justify-items: start;
    gap: calc(0.5 * var(--unit));
    width: calc(16 * var(--unit));
    min-height: calc(9 * var(--unit));
    padding: 0 calc(1.1 * var(--unit));
    background: var(--background);
  }
  .dead-end-sheet > * {
    margin: 0;
    text-wrap: balance;
  }
  .dead-end-sheet > h1 {
    font-size: min(1.5 * var(--unit), 120px);
    line-height: 1.18;
  }
  .dead-end-sheet > p {
    font-size: clamp(14px, 0.46 * var(--unit), 24px);
    line-height: 1.6;
  }
  /* From where the links of the footer end before the disc begins, whatever the
     height. It goes on as far as the footer is high. */
  @media (min-width: 880px) {
    .page:has(> .dead-end) {
      margin-bottom: -116px;
    }
    main:has(.dead-end) + .site-footer {
      position: relative;
    }
  }
  @media (max-width: 760px) {
    /* As wide as the window. Where that is higher than there is room, it is cut at
       the top alone, by four units at the most. */
    .dead-end {
      min-height: calc(23 * min(28px, (100vw - 24px) / 16));
      align-items: end;
    }
    .dead-end-mark {
      --unit: min(28px, (100cqw - 24px) / 16);
      margin-bottom: max(0px, (100cqh - 27 * var(--unit)) / 2);
    }
    .dead-end-sheet {
      gap: calc(0.38 * var(--unit));
      padding: 6px 14px;
    }
    .dead-end-sheet > h1 {
      font-size: calc(1.42 * var(--unit));
    }
  }
  .status-chip {
    display: inline-block;
    width: fit-content;
    max-width: 100%;
    margin: 8px 0;
    padding: 2px 10px;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font: 700 var(--text-note) / 1.6 var(--font-head);
  }
  /* The display above outranks the browser's own [hidden] rule. */
  .status-chip[hidden] {
    display: none;
  }
  .status-hidden {
    color: var(--destructive);
  }
  .data-table {
    width: 100%;
    border-collapse: collapse;
    background: var(--background);
  }
  .data-table th {
    color: var(--muted-foreground);
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.6;
  }
  .cell-label {
    display: none;
  }
  pre.code-block {
    border: 0;
    border-radius: var(--radius);
    background: var(--secondary);
    padding: 12px;
    overflow-x: auto;
  }
  pre.code-block code {
    font: 13px/1.6 var(--font-mono);
    background: none;
    padding: 0;
  }
  p code {
    padding: 0 4px;
    border-radius: var(--radius-xs);
    background: var(--secondary);
  }
  /* The dispute page keeps one space between all of its blocks. */
  .authorship-flow {
    display: flex;
    flex-direction: column;
    gap: 24px;
  }
  .authorship-flow > *,
  .authorship-flow .steps > li:first-child {
    margin-top: 0;
  }
  .authorship-flow > *,
  .authorship-flow .steps > li:last-child {
    margin-bottom: 0;
  }
  .authorship-source {
    overflow-wrap: anywhere;
  }
  .authorship-field > p {
    margin: 8px 0 0;
  }
  .steps {
    list-style: none;
    margin: 0;
    padding: 0;
    counter-reset: step;
  }
  .steps > li {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    gap: 12px;
    align-items: center;
    margin: 12px 0;
    font-size: var(--text-label);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.5;
    counter-increment: step;
  }
  .steps > li::before {
    content: counter(step);
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border-radius: var(--radius-full);
    background: var(--foreground);
    color: var(--background);
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1;
  }
  /* Related links on the editing page of one slide. */
  .link-rows {
    list-style: none;
    margin: 0 0 20px;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .link-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--border);
  }
  .link-row form {
    margin: 0;
  }
  .link-row-place {
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  .link-row-kind {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex: none;
    min-width: 76px;
    min-height: 44px;
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
  }
  .link-row-body {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
  }
  .link-row-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .link-row-site {
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  /* On a narrow screen the kind and "remove" share the first line, and the
     title, the site and the place take the whole second one. */
  @media (max-width: 599px) {
    .link-rows .link-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 8px 12px;
    }
    .link-rows .link-row > .link-row-body {
      grid-column: 1 / -1;
      grid-row: 2;
    }
  }
  .cover-image {
    display: block;
    width: 100%;
    aspect-ratio: 4 / 1;
    object-fit: cover;
    margin: 0 0 32px;
    border-radius: var(--radius);
  }
  .link-missing-address {
    overflow-wrap: anywhere;
  }
  .deck-card > .more-menu {
    width: fit-content;
    margin-inline-start: auto;
  }
  .deck-card > .more-menu .menu-items {
    min-width: min(14em, calc(50vw - 24px));
  }
  /* One part of a page, under a black line. */
  .panel {
    box-sizing: border-box;
    margin: 0;
    padding: 28px 0;
    border-top: var(--line) solid var(--foreground);
  }
  .panel > h2 {
    margin: 0 0 12px;
  }
  /* The ? mark that leads to the help, in the top right corner of what it is
     about: 28px, and 44px to press. */
  .help-mark {
    position: absolute;
    top: 4px;
    right: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    color: var(--muted-foreground);
    text-decoration: none;
  }
  .help-mark > span {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    border: 1px solid var(--control-border, var(--border));
    border-radius: var(--radius-full);
    font-size: var(--text-note);
    font-weight: 700;
    line-height: 1;
  }
  .help-mark:hover,
  .help-mark:focus-visible {
    color: var(--foreground);
  }
  .help-mark:hover > span,
  .help-mark:focus-visible > span {
    border-color: var(--foreground);
  }
  .panel > :last-child,
  .panel > form:last-child > :last-child {
    margin-bottom: 0;
  }
  .panel label:not(:first-child) {
    margin-top: 20px;
  }
  /* A label with its field and note; the fields of a form are 20px apart.
     The label is the first child, so the panel's rule for later labels does
     not push it away from its field. */
  .field {
    margin: 0 0 20px;
  }
  /* A field that goes on from an address: its beginning is shown, only the
     rest is typed. One part for every such field. */
  .prefixed-field {
    display: flex;
    align-items: stretch;
    max-width: 28em;
    border: var(--line) solid var(--input);
    border-radius: 26px;
    overflow: hidden;
    background: var(--background);
  }
  .prefixed-field:focus-within {
    outline: 4px solid var(--ring);
    outline-offset: 3px;
  }
  .prefixed-field > span {
    display: flex;
    align-items: center;
    padding: 0 0 0 20px;
    white-space: nowrap;
    color: var(--muted-foreground);
    font-size: var(--text-body);
  }
  .prefixed-field input,
  .prefixed-field input:focus {
    min-width: 0;
    border: 0;
    border-radius: 0;
    outline: none;
    padding-left: 2px;
  }
  /* A read-only value with the button that copies it. */
  .copy-row {
    display: flex;
    gap: 8px;
  }
  .copy-row input {
    flex: 1;
    min-width: 0;
    max-width: none;
    font-family: var(--font-mono);
    font-size: var(--text-note);
  }
  .copy-row button {
    flex: none;
  }
  /*
   * A copy button holds its words and the words it says once it has copied,
   * stacked in one cell: it is as big as the longer, whichever shows.
   */
  .copy-label {
    display: inline-grid;
  }
  .copy-label > * {
    grid-area: 1 / 1;
  }
  .copy-done,
  [data-copied-now] .copy-idle {
    visibility: hidden;
  }
  [data-copied-now] .copy-done {
    visibility: visible;
  }
  /*
   * A group of choices: each one a mark beside its words, in plain weight,
   * a row at least 44px tall to press. The group is a fieldset with a legend.
   */
  fieldset.choices {
    min-width: 0;
    margin: 0 0 20px;
    padding: 0;
    border: 0;
  }
  .choices legend {
    margin: 0 0 4px;
    padding: 0;
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.7;
  }
  label.choice {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    box-sizing: border-box;
    min-height: 44px;
    margin: 0;
    padding: 8px 0;
    font: 400 var(--text-body) / 1.7 var(--font-sans);
    cursor: pointer;
  }
  /* The slides being reported: the same 16:9 as everywhere they are framed. */
  .report-slide {
    margin: 0 0 24px;
  }
  .report-slide iframe {
    display: block;
    box-sizing: border-box;
    width: 100%;
    aspect-ratio: 16 / 9;
    border: 0;
    background: var(--background);
    outline: 1.5px solid var(--border);
    outline-offset: -1.5px;
  }
  .choice-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  /* Over a list the frame is one line, for the list to begin near the top. */
  @media (min-width: 761px) {
    .drop-zone-row .drop-frame {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 6px 18px;
      padding: 26px 60px;
    }
    .drop-zone-row .drop-title {
      font-size: var(--text-small);
    }
    .drop-zone-row
      :is(.drop-refusal, .drop-picked, .drop-note, .progress, .drop-status) {
      flex-basis: 100%;
      max-width: none;
    }
    /* What was wrong is told first, for the line under it to stay whole. */
    .drop-zone-row .drop-refusal {
      order: -1;
    }
  }
  /* The slides of "Export your data": a group each, not a table. */
  .export-slides {
    list-style: none;
    margin: 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .export-slide {
    padding: 14px 0;
    border-bottom: 1px solid var(--border);
  }
  .export-slide p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .export-slide-name {
    font-weight: 700;
    font-family: var(--font-head);
  }
  .export-slide-state {
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  .export-pages {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-top: 16px;
  }
  .export-pages a,
  .export-help {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
  /* The profile form: fields 20px apart, the social links stacked. */
  .profile-form .field {
    margin: 0 0 20px;
  }
  .profile-form .field > input + input,
  .profile-form .field > .field-error + input {
    margin-top: 8px;
  }
  .picture-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  /* The file field is the pill button's own: the input stays in the page,
     for the keyboard and for screen readers, but is not drawn. */
  /* What the script hides stays hidden whatever display the class gives. */
  .picture-row [hidden],
  #picture-client-error[hidden] {
    display: none;
  }
  /* A panel gives a label after the first one a 20px top margin; this one
     sits in a row, so it has none, or it drops below its neighbours. */
  .picture-row > label.picture-pick {
    margin: 0;
  }
  /* Whatever shows under the row, the saved notice or a refusal, stands 16px
     from it. */
  .picture-row ~ .notice-success,
  .picture-row ~ .notice-danger {
    margin-top: 16px;
  }
  .picture-pick {
    position: relative;
    margin: 0;
  }
  .picture-pick > input[type='file']:disabled {
    cursor: not-allowed;
  }
  .picture-pick:focus-within {
    outline: 4px solid var(--ring);
    outline-offset: 3px;
  }
  .picture-pick > input[type='file'] {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    opacity: 0;
    cursor: pointer;
  }
  .account-facts {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 32px;
    margin: 0 0 16px;
  }
  .account-facts > div {
    flex: 1 1 200px;
    min-width: 0;
  }
  .account-facts dt {
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
  }
  .account-facts dd {
    margin: 4px 0 0;
    overflow-wrap: anywhere;
  }
  .account-facts > .account-devices {
    flex-basis: 100%;
  }
  .device-list {
    list-style: none;
    margin: 8px 0 12px;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .device-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
    padding: 12px 0;
    border-bottom: 1px solid var(--border);
  }
  .device-row-text {
    display: grid;
    gap: 2px;
    flex: 1 1 220px;
    min-width: 0;
  }
  .device-name {
    font-weight: 700;
    font-family: var(--font-head);
  }
  .device-current {
    margin-left: 8px;
    padding: 2px 10px;
    border-radius: var(--radius-full);
    color: var(--foreground);
    background: var(--secondary);
    font: 700 var(--text-note) / 1.6 var(--font-head);
  }
  .device-times {
    font-size: var(--text-note);
    color: var(--muted-foreground);
  }
  .device-row form {
    margin: 0;
  }
  .settings-face {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 64px;
    height: 64px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font-size: var(--text-small);
    font-weight: 800;
    font-family: var(--font-head);
    text-transform: uppercase;
  }
  .settings-face img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  @media (max-width: 599px) {
    .button-primary,
    .cta {
      display: flex;
      width: 100%;
      align-items: center;
      justify-content: center;
    }
    .data-table th {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    .data-table,
    .data-table tbody,
    .data-table tr,
    .data-table td {
      display: block;
      width: auto;
    }
    .data-table tr {
      padding: 8px 0 12px;
      border-bottom: 1px solid var(--border);
    }
    .data-table td {
      border: 0;
      padding: 4px 0;
    }
    .cell-label {
      display: block;
      color: var(--muted-foreground);
      font-size: var(--text-note);
      font-weight: 700;
      font-family: var(--font-head);
      line-height: 1.6;
    }
  }
  .upload-receipt pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .upload-receipt button {
    margin: 12px 8px 0 0;
  }
  .upload-receipt iframe {
    width: 100%;
    height: 65vh;
    border: 0;
    outline: 1.5px solid var(--border);
    outline-offset: -1.5px;
  }
</style>`
