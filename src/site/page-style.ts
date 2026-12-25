import { html, raw } from 'hono/html'
import { toneCss } from '../communities/community-card'
import { READING_TRANSLATION_HOLD_MS } from '../share/reading-translation'
import { HOLD_ANIMATION } from '../share/viewer-translation-hold'
import { dayWidthCss } from '../sticky-notes/day-width'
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
  /* Its cards stand two across until the top page is made anew (#1575). */
  .page.home {
    max-width: 960px;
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
  /* Japanese breaks between phrases where the browser can, not in a word. */
  h1,
  h2,
  h3 {
    word-break: auto-phrase;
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
  .back-link {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin-top: 16px;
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
  .button-danger:disabled,
  .picture-pick:has(> input:disabled) {
    border-color: var(--secondary);
    background: var(--secondary);
    color: var(--disabled-foreground);
    opacity: 1;
    cursor: not-allowed;
  }
  .reason {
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
  .site-header .brand {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    min-width: 0;
    color: inherit;
    text-decoration: none;
    margin-right: auto;
  }
  /* The wordmark of the introduction slide's cover (wordmark.generated.ts):
     26px tall at 203px wide, shrinking when the account area leaves less room. */
  .site-header .brand .wordmark {
    display: block;
    width: 203px;
    max-width: 100%;
    height: auto;
  }
  .site-header :is(.to-upload, .bell) svg {
    flex: none;
    fill: none;
    stroke: currentColor;
    stroke-linecap: round;
    stroke-linejoin: round;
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
  /* Only the mark shows; the word is still read out. */
  @media (max-width: 760px) {
    .site-header {
      gap: 4px;
    }
    .site-header .brand .wordmark {
      width: 164px;
    }
    .site-header .to-upload {
      position: relative;
      width: 44px;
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
  /* And the width of the wider of the two, the way to sign in, or the way to
     upload would move once it is known who is here. */
  @media (scripting: enabled) {
    .site-header .to-upload ~ .account {
      justify-content: flex-end;
      min-width: 104px;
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
  /* The author's picture covers their initial, which stays if it fails. */
  .site-header .avatar img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .site-header .avatar::-webkit-details-marker {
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
    min-width: 200px;
    padding: 6px;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--card);
  }
  .site-header .menu-items form {
    max-width: none;
    margin: 0;
    border-top: 1px solid var(--border);
  }
  .site-header .menu-items a,
  .site-header .menu-items button {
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
  .site-header .menu-items a:hover,
  .site-header .menu-items button:hover {
    background: var(--secondary);
  }
  /* Links in a row, the language choice at the row's right end. */
  .site-footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 20px;
    margin-top: 24px;
    padding: 24px var(--pad);
    font: 700 var(--text-note) / 1.7 var(--font-head);
  }
  /* The languages stay in the device's face: an English page would load the
     Japanese file for the word 日本語. */
  .site-footer p {
    font: 400 var(--text-note) / 1.7 var(--font-sans);
  }
  .site-footer nav {
    display: flex;
    flex-wrap: wrap;
    gap: 0 20px;
  }
  .site-footer p {
    margin: 0 0 0 auto;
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
  /* The icon alone: a 44px square to press, no underline on a mark. */
  .site-footer a.github-link {
    justify-content: center;
    min-width: 44px;
  }
  .site-footer a.github-link:hover {
    text-decoration: none;
  }
  .site-footer strong {
    color: var(--foreground);
  }
  @media (max-width: 599px) {
    .site-footer p {
      flex-basis: 100%;
      margin-left: 0;
    }
  }
  .cards {
    list-style: none;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
    gap: 16px;
  }
  .card {
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 16px;
  }
  .card-title {
    font-weight: 700;
    font-family: var(--font-head);
    font-size: var(--text-body);
    color: inherit;
    overflow-wrap: anywhere;
  }
  .notification-list,
  .settings-rows {
    list-style: none;
    padding: 0;
    display: grid;
  }
  .notification-item {
    position: relative;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    column-gap: 8px;
    padding: 12px 0;
    border-bottom: 1px solid var(--border);
    line-height: 1.6;
    color: inherit;
    text-decoration: none;
  }
  .notification-list .unread .notification-item {
    grid-template-columns: 12px minmax(0, 1fr);
  }
  .notification-item:is(:hover, :focus-visible) .notification-message {
    text-decoration: underline;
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
  .notification-list .unread .notification-message {
    font-weight: 700;
  }
  .notification-message,
  .notification-meta {
    grid-column: 1;
  }
  .notification-list .unread .notification-message,
  .notification-list .unread .notification-meta {
    grid-column: 2;
  }
  .notification-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    font-weight: 400;
    line-height: 1.6;
  }
  /* The word stays for screen readers. The dot is the visual mark. */
  .new-badge {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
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
  .profile-heading {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    column-gap: 12px;
    row-gap: 8px;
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
  .profile .portrait {
    position: relative;
    display: block;
    width: 96px;
    height: 96px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
  }
  .profile .portrait {
    flex: none;
    margin: 0;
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
  .profile-body {
    flex: 1;
    min-width: 0;
  }
  .profile-body h1 {
    margin: 0 0 4px;
  }
  .profile-action {
    flex: none;
    align-self: center;
    margin-left: auto;
  }
  /* Follow, then the ⋯ menu; a refused follow keeps its note under it. */
  .profile-buttons {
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
    /* The buttons move to the left, so the ⋯ menu opens rightward and
       stays on the screen. */
    .profile-menu .menu-items {
      right: auto;
      left: 0;
    }
  }
  .profile .portrait-initial {
    display: grid;
    place-items: center;
    color: var(--muted-foreground);
    font-size: 40px;
    font-weight: 800;
    font-family: var(--font-head);
    line-height: 1;
  }
  .profile .profile-bio {
    margin: 8px 0 0;
    max-width: 60ch;
    overflow-wrap: anywhere;
    /* The author's own line breaks stay. */
    white-space: pre-line;
  }
  .profile .facts {
    list-style: none;
    margin: 12px 0;
    padding: 0;
    display: flex;
    flex-wrap: wrap;
    /* Rows 44px apart, so the touch areas of the links on them do not overlap. */
    gap: 26px 20px;
    overflow-wrap: anywhere;
  }
  /* Links in one row keep a space between them. */
  .profile .facts li a + a {
    margin-left: 14px;
  }
  .profile .fact-name {
    color: var(--muted-foreground);
    font-size: var(--text-note);
    margin-right: 4px;
  }
  .card-meta,
  .empty {
    color: var(--muted-foreground);
    font-size: var(--text-note);
    margin: 8px 0 0;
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
    margin: 32px 0 24px;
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
  .profile-tabs a:focus-visible,
  .home-tab-row [role='tab']:focus-visible {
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

  .followed-community-list {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .followed-community {
    padding: 20px 0;
    border-bottom: 1px solid var(--border);
  }
  .followed-community-head {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;
  }
  .followed-community-name {
    flex: 1;
    min-width: 0;
    font-weight: 700;
    font-family: var(--font-head);
    overflow-wrap: anywhere;
  }
  .followed-community-name a {
    color: var(--foreground);
  }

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
  /*
   * While the held image is on its way the cover shows a pale face that
   * breathes, not the black stage with a name that the image would replace.
   * The image paints over it as soon as it arrives, and the script marks a
   * loaded cover (data-loaded) so the pulse stops behind a transparent image
   * and the stage shows there as before. A failed image gives the black face
   * and the name back.
   */
  .deck-cover[data-hold-name] {
    background: var(--secondary);
  }
  .deck-cover[data-hold-name]::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--border);
    opacity: 0;
  }
  .deck-cover[data-hold-name]:is(
      [data-loaded],
      :has(> img[data-cover][hidden])
    ) {
    background: var(--stage);
  }
  .deck-cover[data-hold-name]:is(
      [data-loaded],
      :has(> img[data-cover][hidden])
    )::before {
    display: none;
  }
  /* Without script a failed image cannot be seen, so the name stays shown. */
  @media (scripting: none) {
    .deck-cover[data-hold-name] {
      background: var(--stage);
    }
    .deck-cover[data-hold-name]::before {
      display: none;
    }
    .deck-cover[data-hold-name] > .deck-cover-name {
      visibility: visible;
    }
  }
  @keyframes cover-pulse {
    50% {
      opacity: 1;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .deck-cover[data-hold-name]::before {
      animation: cover-pulse 1.6s ease-in-out infinite;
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
  .citation-row[data-translation-hold] .citation-title,
  .deck-card[data-translation-hold] .deck-name,
  :is(.deck-card, .timeline-card-body, .citation-row)[data-translation-hold]
    .deck-cover:is(:not([data-hold-name]), :has(> img[data-cover][hidden]))
    > .deck-cover-name {
    opacity: 0;
    animation: ${raw(HOLD_ANIMATION)} 0s ${READING_TRANSLATION_HOLD_MS}ms
      forwards;
  }
  :is(.deck-card, .timeline-card-body, .citation-row)[data-translation-hold]
    .deck-cover:is(:not([data-hold-name]), :has(> img[data-cover][hidden])) {
    background: var(--secondary);
    animation: deck-cover-release 0s ${READING_TRANSLATION_HOLD_MS}ms forwards;
  }
  @keyframes deck-cover-release {
    to {
      background-color: var(--stage);
    }
  }
  :is(
      .published,
      .community-page,
      .followed-communities,
      .home-tabs,
      .citations-list
    )
    [data-viewer-translation]
    .viewer-notice {
    flex-wrap: wrap;
  }
  :is(
      .published,
      .community-page,
      .followed-communities,
      .home-tabs,
      .citations-list
    )
    [data-viewer-translation]
    .viewer-notice
    p
    span {
    white-space: normal;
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
  /*
   * The top page's cards hold the same height whether they are placeholders,
   * real or spares (F03-AC80, F03-AC83): the name takes two lines, the
   * line under it one.
   */
  .home .deck-card .deck-name {
    min-height: 48px;
  }
  .home .deck-card .card-meta {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Room kept for cards that did not come, and for a visitor who is no one. */
  .home-spare {
    visibility: hidden;
  }
  /*
   * In a tab on a narrow screen, cards stand one across, and the room of
   * the cards that did not come would leave a long blank above the footer:
   * it goes once the list came (F03-AC179). Placeholders still hold it.
   */
  @media (max-width: 599px) {
    .home-tabs .home-spare {
      display: none;
    }
    /* With no spares under it, a note stands in the flow. */
    .home-tabs .home-room-note {
      position: static;
      padding: 48px 16px 0;
    }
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
   * The tabs of the top page's lists (F03-AC158), drawn as a profile's are.
   * They stay on one row: where they are wider than the page, the row alone
   * slides sideways, and the page does not (F03-AC171).
   */
  .home-tab-row {
    display: flex;
    flex-wrap: nowrap;
    gap: 0 24px;
    margin: 40px 0 24px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: thin;
  }
  .home-tab-row [role='tab'] {
    flex: none;
    white-space: nowrap;
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    margin: 0;
    padding: 0 4px;
    border: 0;
    border-bottom: 4px solid transparent;
    background: none;
    color: var(--muted-foreground);
    font: 700 var(--text-label) / 1.4 var(--font-head);
    cursor: pointer;
  }
  .home-tab-row [role='tab'][aria-selected='true'] {
    border-bottom-color: var(--foreground);
    color: var(--foreground);
  }
  .home-tabs [role='tabpanel'][hidden] {
    display: none;
  }
  /* On a narrow screen a tab's slides stand one across (F03-AC171). */
  @media (max-width: 599px) {
    .home-tabs .deck-grid {
      grid-template-columns: minmax(0, 1fr);
    }
  }
  /*
   * In a tab, a note stands at the top of the room it holds: one across on
   * a narrow screen, that room is tall, and a note in its middle would sit
   * far below the tabs. The room keeps its height (F03-AC178).
   */
  .home-tabs .home-room-note {
    justify-content: flex-start;
    padding-top: 48px;
  }
  /* With no card to show, the note stands alone in place of the room. */
  .home-tabs .home-room-empty {
    position: static;
    padding: 48px 16px 0;
  }
  /*
   * "Show more" under a tab's cards, and the note that takes its place
   * when the next cards could not be read (F03-AC162, F03-AC165).
   */
  .home-tabs .home-more,
  .home-more-note {
    display: flex;
    margin: 32px 0 0;
  }
  .home-more-note {
    flex-direction: column;
    gap: 12px;
    align-items: flex-start;
    color: var(--muted-foreground);
  }
  .home-more-note p {
    margin: 0;
  }
  /* What following does, for a visitor who is not signed in (F03-AC167). */
  .home-prompt .home-prompt-title {
    color: var(--foreground);
    font-weight: 700;
    font-family: var(--font-head);
  }
  .home-room {
    position: relative;
  }
  .home-room-note p {
    margin: 0;
  }
  .home-room-note {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    align-items: center;
    justify-content: center;
    margin: 0;
    padding: 0 16px;
    color: var(--muted-foreground);
    text-align: center;
  }
  .recent-message {
    color: var(--muted-foreground);
  }
  /*
   * Under each card's author in the "followed communities" tab, the
   * community, after a small mark of its color (F31-AC4). The mark is the
   * only place the community's color reaches on a card (D-45).
   */
  .card-community {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .card-community a {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .community-mark {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 3px;
  }
  .community-mark-red {
    background: var(--community-red);
  }
  .community-mark-orange {
    background: var(--community-orange);
  }
  .community-mark-yellow {
    background: var(--community-yellow);
  }
  .community-mark-green {
    background: var(--community-green);
  }
  .community-mark-navy {
    background: var(--community-navy);
  }
  /*
   * A list of communities (F30-AC46): one card across on a phone, two or
   * three wider. Each card is its cover, its logo beside its name, and its
   * description cut at two lines, and every card is as tall as the others:
   * the cover is 4:1, the name takes two lines beside the logo, and the
   * description holds two lines even when it is short or empty.
   */
  .community-grid {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 24px;
  }
  @media (min-width: 600px) {
    .community-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 24px 16px;
    }
  }
  @media (min-width: 760px) {
    .community-grid {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 24px;
    }
  }
  .community-card {
    min-width: 0;
  }
  .community-card > a,
  .community-card > div {
    display: block;
    color: var(--foreground);
    text-decoration: none;
  }
  .community-card-cover {
    display: grid;
    aspect-ratio: 4 / 1;
    margin-bottom: 12px;
    border-radius: var(--radius);
    background: var(--muted);
    overflow: hidden;
  }
  .community-card-cover img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* The squares stay square inside the 4:1 frame, none cut at the edge. */
  .community-card-cover-pattern {
    grid-template-columns: repeat(8, minmax(0, 1fr));
    align-content: center;
    gap: 4px;
    background: none;
  }
  .community-card-cover-pattern > span {
    aspect-ratio: 1;
    border-radius: 18%;
  }
  .community-card-head {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 48px;
  }
  .community-card-logo {
    display: grid;
    place-items: center;
    flex: none;
    box-sizing: border-box;
    width: 48px;
    height: 48px;
    border-radius: 22%;
    font-size: 22px;
    font-weight: 800;
    font-family: var(--font-head);
    line-height: 1;
    object-fit: cover;
    overflow: hidden;
  }
  /* A placeholder's logo, while the top page's list is on its way. */
  .community-card > div .community-card-logo {
    background: var(--muted);
  }
  .community-card-name,
  .community-card-description {
    display: -webkit-box;
    min-width: 0;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .community-card-name {
    font-size: var(--text-body);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.5;
  }
  .community-card-description {
    min-height: 3.2em;
    margin-top: 8px;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    line-height: 1.6;
  }
  ${raw(toneCss)}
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
  .drop-zone-large .drop-mark {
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
  .drop-zone-large .drop-title {
    font-size: var(--text-small);
  }
  /* A signed-in visitor's frame on the top page is the small one from the first
     paint, as the part makes it once it knows who is here: what is under it
     does not move. */
  .home[data-member='yes'] .drop-zone-large .drop-frame {
    min-height: 0;
  }
  .home[data-member='yes'] .drop-zone-large .drop-mark {
    width: 44px;
    height: 44px;
    stroke-width: 2.4;
  }
  .home[data-member='yes'] .drop-zone-large .drop-title {
    font-size: var(--text-label);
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
  .drop-zone:is([data-over], [data-busy], [data-picked]) .drop-frame {
    border-style: solid;
    border-color: var(--foreground);
    background: var(--background);
  }
  /* The rest keeps its place, so the frame does not move under the file, and
     lets the pointer through, so that crossing it is not leaving the frame. */
  .drop-zone[data-over] .drop-frame > * {
    pointer-events: none;
  }
  .drop-zone[data-over]
    .drop-frame
    > :not(.drop-mark, .drop-title, [data-drop-input]) {
    visibility: hidden;
  }
  /* The large frame has a height of its own, so what is left can move to its
     middle. */
  .drop-zone-large[data-over] .drop-frame > :not(.drop-mark, .drop-title) {
    display: none;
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
  .notes-list {
    max-width: 880px;
    margin: 20px 0 40px;
    overflow-wrap: anywhere;
  }
  .notes-controls {
    position: relative;
  }
  .notes-heading,
  .notes-search,
  .note-filters {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .notes-controls [hidden] {
    display: none;
  }
  .notes-heading h1 {
    margin: 0 auto 0 0;
  }
  .notes-icon,
  .note-chip {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    border: var(--line) solid var(--input);
    border-radius: var(--radius-full);
    background: var(--background);
    color: inherit;
    text-decoration: none;
    cursor: pointer;
  }
  .notes-icon {
    width: 44px;
    height: 44px;
    font-size: 22px;
  }
  .notes-icon svg {
    width: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
  }
  .notes-search input[type='search'] {
    flex: 1;
    min-width: 0;
    height: 44px;
    padding-inline: 14px;
    border: var(--line) solid var(--input);
    border-radius: var(--radius-full);
    font: inherit;
  }
  .notes-menu {
    position: absolute;
    z-index: 2;
    inset: calc(100% + 6px) 0 auto auto;
    min-width: 164px;
    padding: 6px;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--background);
  }
  .notes-menu a {
    display: flex;
    align-items: center;
    gap: 10px;
    padding-inline: 12px;
    min-height: 44px;
    color: inherit;
    text-decoration: none;
    font: 700 var(--text-note) / 1.4 var(--font-head);
    border-radius: var(--radius-sm);
  }
  .notes-menu a span {
    width: 14px;
  }
  .note-filters {
    overflow-x: auto;
    padding: 8px;
    margin: 8px -8px;
  }
  .note-chip {
    gap: 6px;
    height: 36px;
    padding-inline: 14px;
    font: 700 var(--text-note) / 1.4 var(--font-head);
  }
  .note-chip[aria-current='true'] {
    background: color-mix(in srgb, var(--note-color) 12%, var(--background));
    border-color: var(--note-color);
  }
  .note-all {
    --note-color: var(--muted-foreground);
  }
  .note-red {
    --note-color: var(--community-red);
  }
  .note-orange {
    --note-color: var(--community-orange);
  }
  .note-yellow {
    --note-color: var(--community-yellow);
  }
  .note-green {
    --note-color: var(--community-green);
  }
  .note-navy {
    --note-color: var(--community-navy);
  }
  .note-swatch {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .note-group {
    margin-top: 20px;
  }
  .note-group h2 {
    margin: 0;
    font: 700 var(--text-note) / 1.5 var(--font-head);
  }
  .note-group ul {
    display: grid;
    gap: 8px;
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
  }
  .note-slide {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-block: 6px;
    border-bottom: 1px solid var(--border);
    color: inherit;
    text-decoration: none;
  }
  .note-slide:hover h2 {
    text-decoration: underline;
  }
  .note-slide > .deck-cover {
    flex: 0 0 96px;
  }
  .notes-list .deck-cover {
    margin: 0;
  }
  .note-entry {
    display: flex;
    align-items: flex-start;
    position: relative;
    gap: 20px;
    padding: 16px 18px;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: var(--radius-sm) var(--radius-sm) 0 var(--radius-sm);
  }
  .note-entry::after {
    content: '';
    position: absolute;
    right: -1px;
    bottom: -1px;
    width: 20px;
    height: 20px;
    background: linear-gradient(
      to bottom right,
      var(--note-color, var(--muted-foreground)) 0 calc(50% - 0.5px),
      var(--border) calc(50% - 0.5px) calc(50% + 0.5px),
      var(--background) calc(50% + 0.5px) 100%
    );
    pointer-events: none;
  }
  .note-image {
    flex: 0 0 208px;
  }
  @media (forced-colors: active) {
    .note-entry::after {
      background: linear-gradient(
        to bottom right,
        CanvasText 0 calc(50% - 0.5px),
        CanvasText calc(50% - 0.5px) calc(50% + 0.5px),
        Canvas calc(50% + 0.5px) 100%
      );
    }
  }
  /* The one note card, shared by the end card and the page note dialog so
     that both look and lay out the same. */
  .note-card {
    box-sizing: border-box;
    width: 100%;
    flex: none;
    display: flex;
    flex-direction: column;
    padding: 16px;
    color: var(--card-foreground);
    border: 1px solid transparent;
    position: relative;
    isolation: isolate;
  }
  .note-card::before {
    content: '';
    position: absolute;
    inset: -1px;
    z-index: -1;
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px 12px 0 12px;
    /* The corner past the fold is cut away, so what lies behind shows there. */
    clip-path: polygon(
      0 0,
      100% 0,
      100% calc(100% - 20px),
      calc(100% - 20px) 100%,
      0 100%
    );
  }
  .note-card::after {
    content: '';
    position: absolute;
    right: -1px;
    bottom: -1px;
    width: 20px;
    height: 20px;
    background: linear-gradient(
      to bottom right,
      var(--note-color, var(--muted-foreground)) 0 calc(50% - 1px),
      var(--border) calc(50% - 1px) 50%,
      transparent 50% 100%
    );
    pointer-events: none;
  }
  @media (forced-colors: active) {
    .note-card::after {
      background: linear-gradient(
        to bottom right,
        CanvasText 0 calc(50% - 1px),
        CanvasText calc(50% - 1px) 50%,
        transparent 50% 100%
      );
    }
  }
  .note-card textarea {
    flex: 1;
    /* The page's textarea is capped at 28em; the card's memo uses its width. */
    max-width: none;
    /* About six lines: a memo at its limit fits at the card's full width. */
    min-height: 10em;
    width: 100%;
    box-sizing: border-box;
    display: block;
    resize: none;
    border: none;
    border-radius: 0;
    padding: 0;
    color: inherit;
    font: 16px/1.6 var(--font-sans);
    background: none;
  }
  /* The caret shows focus. */
  .note-card textarea:focus {
    outline: none;
  }
  .note-card-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  /* The status, the error and the count gather at the right end, under the
     memo's last line, whichever of them show. */
  .note-card-row [role='status'] {
    margin-inline-start: auto;
  }
  .note-actions {
    position: relative;
    margin-inline-start: 8px;
  }
  .note-actions-trigger {
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--muted);
    color: var(--foreground);
    font-size: var(--text-small);
    cursor: pointer;
  }
  .note-menu {
    box-sizing: border-box;
    position: absolute;
    z-index: 2;
    top: 100%;
    right: 0;
    width: 248px;
    padding: 6px;
    background: var(--card);
    color: var(--card-foreground);
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
  }
  .note-menu hr {
    border: 0;
    border-top: 1px solid var(--border);
    margin: 4px 0;
  }
  .note-menu button {
    width: 100%;
    padding: 8px 12px;
    text-align: start;
    background: transparent;
    color: inherit;
    border: 0;
    font: 700 var(--text-note) / 1.4 var(--font-head);
    cursor: pointer;
    min-height: 44px;
    border-radius: var(--radius-sm);
  }
  .note-menu button.note-delete {
    color: var(--destructive);
    display: flex;
    align-items: center;
    gap: 8px;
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
    gap: 8px;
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
  .notes-list .note-entry[hidden],
  .note-group:not(:has(.note-entry:not([hidden]))),
  .notes-list:not(:has(.note-entry:not([hidden]))) > .note-matching {
    display: none;
  }
  .note-menu button:hover,
  .note-menu button:focus-visible {
    background: var(--muted);
  }
  .note-entry:has(.note-menu:not([hidden])),
  .note-card:has(.note-menu:not([hidden])) {
    z-index: 2;
  }
  .note-count {
    margin-inline-start: auto;
    font-variant-numeric: tabular-nums;
  }
  /* Beside the status in the card's row; the status already takes the free space. */
  .note-card-row .note-count {
    margin-inline-start: 12px;
  }
  /* At the limit; also past it for a note that predates the limit. */
  .note-count-full {
    color: var(--destructive);
    font-weight: 700;
  }
  .sticky-colors label {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .sticky-colors input {
    appearance: none;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    border: 1px solid var(--muted-foreground);
  }
  .sticky-dialog[data-color='red'],
  .note-card[data-color='red'] {
    --note-color: var(--community-red);
  }
  .sticky-colors input[value='red'] {
    background: var(--community-red);
  }
  .sticky-dialog[data-color='orange'],
  .note-card[data-color='orange'] {
    --note-color: var(--community-orange);
  }
  .sticky-colors input[value='orange'] {
    background: var(--community-orange);
  }
  .sticky-dialog[data-color='yellow'],
  .note-card[data-color='yellow'] {
    --note-color: var(--community-yellow);
  }
  .sticky-colors input[value='yellow'] {
    background: var(--community-yellow);
  }
  .sticky-dialog[data-color='green'],
  .note-card[data-color='green'] {
    --note-color: var(--community-green);
  }
  .sticky-colors input[value='green'] {
    background: var(--community-green);
  }
  .sticky-dialog[data-color='navy'],
  .note-card[data-color='navy'] {
    --note-color: var(--community-navy);
  }
  .sticky-colors input[value='navy'] {
    background: var(--community-navy);
  }
  .sticky-colors input:checked {
    outline: 2px solid var(--foreground);
    outline-offset: 2px;
  }
  .sticky-colors input:focus-visible {
    outline: 4px solid var(--ring);
    outline-offset: 3px;
  }
  .note-stack {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }
  /* Quieter than the share buttons: the same 44px circle, with a fainter,
     thinner outline. The cross is drawn, so it sits at the circle's centre
     whatever the font. */
  .note-close {
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    color: var(--primary-foreground);
    border: 1px solid color-mix(in srgb, currentColor 45%, transparent);
    border-radius: 50%;
    cursor: pointer;
    opacity: 0.8;
  }
  .note-close:hover,
  .note-close:focus-visible {
    opacity: 1;
  }
  .note-close svg {
    display: block;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .sticky-colors {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  /* The list entry draws the box and the fold; the card inside draws neither. */
  .list-note {
    padding-inline-end: 44px;
  }
  .list-note .note-actions {
    position: absolute;
    top: 4px;
    right: 4px;
  }
  /* The press area stays 44px square (F48-AC77); the drawn circle is the
     36px of .button-icon: the fill stops at the content box. */
  .list-note .note-actions-trigger {
    padding: 4px;
    background-clip: content-box;
    font-size: var(--text-body);
  }
  .list-note .note-actions-trigger:focus-visible {
    outline-offset: -4px;
  }
  .list-note .note-card {
    position: static;
    isolation: auto;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    clip-path: none;
  }
  .list-note .note-card::before,
  .list-note .note-card::after {
    content: none;
  }
  .list-note .note-card textarea[hidden] {
    display: none;
  }
  .list-note .note-card textarea {
    max-width: none;
    /* Four lines: room to write, wider than the memo it replaces. */
    min-height: 6.4em;
    width: 100%;
    background: none;
    font-family: inherit;
  }
  .list-note .note-card-row,
  .list-note .sticky-colors {
    flex-wrap: nowrap;
  }
  .list-note .sticky-colors label {
    min-width: 24px;
  }
  .list-note button.note-memo {
    max-width: 100%;
    text-align: start;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
    font-family: inherit;
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  .note-details {
    flex: 1;
    min-width: 0;
  }
  .note-main {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }
  .note-main > :first-child {
    flex: 1;
    min-width: 0;
  }
  /* The room beside every frame of the list is the widest day on the page (a
     step in data-day-width, one rule each) and the gap, so the frames and
     their days together reach the rule above. A note on a slide the service
     stopped showing has no day, and keeps the same room. */
  ${raw(dayWidthCss)} .note-main > time {
    position: absolute;
    inset-inline-start: calc(100% + 8px);
    top: 26px;
    transform: translateY(-50%);
    white-space: nowrap;
  }
  .list-note .note-card textarea,
  .note-memo {
    white-space: pre-wrap;
    font-size: var(--text-body);
    line-height: 1.6;
  }
  .note-group time,
  .note-status,
  .note-group .card-author,
  .note-muted {
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  .note-status {
    display: block;
  }
  /* Allow 208px for the image, 20px for the gap, 32px for page gutters,
     38px for frame padding and borders, 44px for actions, up to 128px
     for the date, and at least 300px for the memo (770px total). */
  @media (max-width: 800px) {
    :where(.notes-list[data-day-width]) .note-entry {
      margin-inline-end: 0;
    }
    .note-entry:has(time) {
      margin-block-start: 1.75em;
    }
    .note-main > time {
      inset-inline-start: auto;
      inset-inline-end: 0;
      top: auto;
      bottom: calc(100% + 4px);
      transform: none;
    }
  }
  @media (max-width: 600px) {
    .notes-list {
      margin-block: 20px;
    }
    .note-entry {
      flex-direction: column;
      align-items: stretch;
    }
    .note-entry:has(.list-note) {
      padding-top: 52px;
    }
    .list-note {
      padding-inline-end: 0;
    }
    .note-image {
      flex: none;
    }
    .note-slide > .deck-cover {
      flex-basis: 72px;
    }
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
  .external-source {
    overflow-wrap: anywhere;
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
  .external-presenter-post {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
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
  /* The default cover of a community or an event (D-46): rounded squares in
     two rows, sixteen across, eight on a screen 600px wide or less. */
  .cover-pattern {
    display: grid;
    grid-template-columns: repeat(16, minmax(0, 1fr));
    gap: clamp(4px, 0.8vw, 8px);
    margin: 0 0 32px;
  }
  .cover-pattern > span {
    aspect-ratio: 1;
    border-radius: 18%;
  }
  @media (max-width: 600px) {
    .cover-pattern {
      grid-template-columns: repeat(8, minmax(0, 1fr));
    }
    .cover-pattern > span:nth-child(n + 9):nth-child(-n + 16),
    .cover-pattern > span:nth-child(n + 25) {
      display: none;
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
  /* The page of the links to one address: its community's cover, or with
     none its heading, starts 40px below the site header. */
  .event-page {
    padding-top: 40px;
  }
  .event-head {
    margin: 0 0 40px;
  }
  .deck-card > .more-menu {
    width: fit-content;
    margin-inline-start: auto;
  }
  .deck-card > .more-menu .menu-items {
    min-width: min(14em, calc(50vw - 24px));
  }
  .event-heading-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px 16px;
  }
  .event-heading-row > a {
    margin-inline-start: auto;
  }
  .event-head h1 {
    margin: 8px 0 16px;
    overflow-wrap: anywhere;
  }
  .event-community {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: var(--text-note);
  }
  .event-community-prompt {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    max-width: 40em;
    color: var(--muted-foreground);
  }
  .event-talks .link-row-body,
  .community-event .link-row-body {
    overflow-wrap: anywhere;
  }
  .event-talks h2 {
    display: flex;
    align-items: baseline;
    gap: 12px;
  }
  .external-talks-heading {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 16px;
    margin-bottom: 12px;
  }
  .external-talks-heading h2 {
    margin: 0;
  }
  @media (max-width: 599px) {
    .external-talks-heading {
      gap: 8px;
    }
    .external-talks-heading h2 {
      gap: 6px;
    }
    .external-talks-heading > .button-secondary {
      min-height: 44px;
      padding-inline: 12px;
      font-size: var(--text-note);
      overflow-wrap: anywhere;
      max-width: 100%;
    }
  }
  .event-talks-count {
    color: var(--muted-foreground);
    font-size: var(--text-note);
    font-weight: 400;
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
  /* A panel with a ? mark for its help in the top right corner. The mark is
     28px, and 44px to press; the heading leaves room for it. */
  .panel-with-help {
    position: relative;
  }
  .panel-with-help > h2 {
    padding-right: 40px;
  }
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
  /* A panel of one row: the mark sits in the middle of the row. */
  .panel-compact > .help-mark {
    top: 50%;
    transform: translateY(-50%);
  }
  .help-mark:hover,
  .help-mark:focus-visible {
    color: var(--foreground);
  }
  .help-mark:hover > span,
  .help-mark:focus-visible > span {
    border-color: var(--foreground);
  }
  /* A panel that holds one row: less space above and below it than the others. */
  .panel-compact {
    padding-block: 12px;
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
  /* The way to change the end of a slide's URL: a link that opens the field. */
  .url-change {
    margin: 0;
  }
  .url-change > summary {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    cursor: pointer;
    font-weight: 700;
    font-family: var(--font-head);
    text-decoration: underline;
  }
  .url-change[open] > summary {
    margin-bottom: 4px;
  }
  .url-change > form {
    margin: 0;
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
    background: var(--stage);
    outline: 1.5px solid var(--border);
    outline-offset: -1.5px;
  }
  .choice-row {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  /*
   * One slide's page: one column, in the order the author works through it.
   * The boxes keep their own margins, so the column only spaces the rest.
   */
  .deck-page {
    max-width: 720px;
  }
  .deck-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px 16px;
    margin: 0 0 32px;
  }
  .deck-head h1 {
    flex: 1 1 320px;
    min-width: 0;
    margin: 0;
    font-size: var(--text-medium);
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  /* The title and description form: the fields span the panel. */
  .deck-meta {
    flex: 1 1 100%;
    margin: 0;
  }
  .deck-meta form {
    margin: 0;
  }
  .deck-meta > [role] {
    margin: 0 0 16px;
  }
  .deck-meta-source {
    overflow-wrap: anywhere;
  }
  .deck-meta-source > button {
    margin: 0 0 0 8px;
    padding: 2px 10px;
  }
  .deck-meta textarea {
    resize: vertical;
  }
  /* An external slide's buttons: publish or stop, and open it. */
  .external-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .external-actions > form {
    margin: 0;
  }
  .external-actions > form > button:last-child {
    margin-top: 0;
  }
  .deck-page > [data-deck-frame] {
    margin-bottom: 32px;
  }
  .deck-page > .panel {
    margin-bottom: 32px;
  }
  /*
   * The slide frame: its notices, then the one or two versions, then the drop
   * zone for a new one. The zone is low under the rows, its title, button and
   * note on one line where they fit; it is large only while no version was
   * received, as dropping is then all the author can do here.
   */
  [data-deck-frame='slide'] > h2 + * {
    margin-top: 0;
  }
  [data-deck-frame='slide'] .drop-zone {
    margin: 16px 0 0;
  }
  .drop-zone-low .drop-frame {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-start;
    gap: 2px 12px;
    padding: 6px 16px;
    text-align: start;
  }
  .drop-zone-low .drop-mark {
    width: 28px;
    height: 28px;
  }
  .drop-zone-low :is(.drop-refusal, .drop-note, .progress, .drop-status) {
    flex-basis: 100%;
  }
  .drop-zone-first .drop-frame {
    min-height: 160px;
  }
  .version-rows {
    list-style: none;
    margin: 16px 0 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .version-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 14px 0;
    border-bottom: 1px solid var(--border);
  }
  /* The row's button keeps to the right end, also when it wraps under. */
  .version-row form {
    margin: 0 0 0 auto;
  }
  .version-row form > button {
    margin-top: 0;
  }
  .version-row-text {
    flex: 1 1 240px;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  /* The version's name, with the publication tag beside it on the first row. */
  .version-row-name {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .version-row-kind {
    font-weight: 700;
    font-family: var(--font-head);
  }
  /*
   * On a narrow screen the name, its tag and the date take the whole line,
   * and "view" and the button go under them.
   */
  @media (max-width: 599px) {
    .version-row-text {
      flex-basis: 100%;
    }
  }
  .version-row-date {
    color: var(--muted-foreground);
    font-size: var(--text-note);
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
  /* The author's slides, one row each. */
  .deck-rows {
    list-style: none;
    margin: 40px 0 0;
    padding: 0;
    border-top: 1px solid var(--border);
  }
  .deck-row {
    display: grid;
    grid-template-columns: 128px minmax(0, 1fr) auto auto;
    gap: 8px 16px;
    align-items: center;
    padding: 16px 0;
    border-bottom: 1px solid var(--border);
  }
  .deck-row-cover {
    display: block;
  }
  .deck-row .deck-cover {
    margin: 0;
  }
  .deck-row p {
    margin: 0;
  }
  .deck-row-name {
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.5;
  }
  .deck-row-name a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    color: inherit;
    text-decoration: none;
  }
  .deck-row-name a:hover {
    text-decoration: underline;
  }
  .deck-row-edit {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    white-space: nowrap;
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
  .settings-identity {
    display: flex;
    align-items: center;
    gap: 16px;
    margin-bottom: 16px;
  }
  .settings-identity p {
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
    .deck-row {
      grid-template-columns: 96px minmax(0, 1fr);
    }
    .deck-row .status-chip {
      grid-column: 1;
      justify-self: start;
    }
    .deck-row-edit {
      grid-column: 2;
      justify-self: end;
    }
  }
  /* A table in a narrow column is stacked at every width. */
  .stacked-table th {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }
  .stacked-table,
  .stacked-table tbody,
  .stacked-table tr,
  .stacked-table td {
    display: block;
    width: auto;
  }
  .stacked-table tr {
    padding: 8px 0 12px;
    border-bottom: 1px solid var(--border);
  }
  .stacked-table td {
    border: 0;
    padding: 4px 0;
  }
  .stacked-table .cell-label {
    display: block;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.6;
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
