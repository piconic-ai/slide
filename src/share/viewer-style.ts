import { html, raw } from 'hono/html'
import { READING_FRAME_WIDTH, READING_FRAME_HEIGHT } from './reading-geometry'
import { READING_TRANSLATION_HOLD_MS } from './reading-translation'
import { viewerNoticeCss } from './viewer-notice-style'
import { HOLD_ANIMATION } from './viewer-translation-hold'

/**
 * What only the viewer needs on top of the shared page styles: the stage
 * the slides run in, and the rows under it.
 */
export const viewerStyle = html`<style>
  .page.viewer {
    padding-top: 24px;
  }
  .viewer .source-fallback {
    min-height: clamp(180px, 38vw, 360px);
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 16px;
    padding: 24px;
    text-align: center;
    background: var(--muted);
  }
  .viewer .source-fallback p {
    margin: 0;
    color: var(--muted-foreground);
  }
  .viewer .source-fallback .related-link {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--primary-foreground);
  }
  /* Related links: round links that wrap, one per link. */
  .related-links {
    margin: 32px 0 0;
  }
  .related-links h2 {
    margin: 0 0 12px;
  }
  .related-links ul {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    list-style: none;
    margin: 0;
    padding: 0;
    min-width: 0;
  }
  .related-links li {
    max-width: 100%;
    min-width: 0;
  }
  .related-links .related-link-card-row {
    width: 100%;
    max-width: 560px;
    margin-inline-end: max(0px, calc(100% - 560px));
  }
  .related-link-card {
    display: grid;
    grid-template-columns: 48px minmax(0, 1fr) 20px;
    align-items: center;
    box-sizing: border-box;
    min-height: 76px;
    padding: 14px 16px;
    gap: 14px;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    background: var(--card);
    color: var(--foreground);
    text-decoration: none;
  }
  .related-link-card:hover {
    border-color: var(--input);
    background: var(--secondary);
  }
  .related-link-card small,
  .related-link-card svg {
    color: var(--muted-foreground);
  }
  .related-link-card small {
    font-size: var(--text-note);
  }
  .related-link-card-text > * {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    line-height: 1.6;
  }
  .related-link-card-text > strong {
    font: 700 var(--text-label) / 1.5 var(--font-head);
  }
  .related-links li:has(.x-post) {
    width: min(100%, 550px);
  }
  .x-post {
    display: block;
    width: 100%;
    border: 0;
  }
  .related-links .x-post + .related-link {
    width: fit-content;
  }
  .related-links .x-post:not([height='1']) + a {
    display: none;
  }
  .related-link {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    min-height: 44px;
    padding: 0 16px;
    border: var(--line) solid var(--input);
    border-radius: var(--radius-full);
    color: var(--foreground);
    text-decoration: none;
  }
  .related-link-kind {
    flex: none;
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
  }
  .related-link-title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .related-link-site {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 40%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  .related-link .link-icon {
    flex: none;
  }
  /* The way to the page of the slides that carry the same link. */
  .related-link-page {
    display: block;
    margin: 4px 16px 0;
    font-size: var(--text-note);
  }
  /* What the author is told above slides readers cannot see. */
  ${raw(viewerNoticeCss)} .viewer-notice form {
    margin: 0;
  }
  .viewer-notice-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .viewer-notice-quiet {
    border-width: 1px;
    border-color: var(--border);
  }
  .viewer-notice[hidden] {
    display: none;
  }
  /* The slides take the full width of the column, 16:9. */
  .stage > iframe {
    display: block;
    width: 100%;
    aspect-ratio: 16 / 9;
    max-height: calc(100vh - 230px);
    max-height: calc(100dvh - 230px);
    border: 0;
    background: var(--stage);
    transition: opacity 0.25s ease-out;
  }
  /*
   * While a translation is expected, the frame is see-through, so a reader who
   * asked for English never sees the Japanese first (F50-AC33). It is not
   * black: the page shows through, and the slides fade in once they are
   * ready. Full screen is the exception: the slides fill the screen, so a
   * see-through frame would show the viewer behind it. There the frame goes
   * black, as when full screen opens. The animation lets go after a few
   * seconds even when no script runs.
   */
  .stage > iframe[data-translation-hold] {
    opacity: 0;
    /* Hiding is at once: only letting go fades in. A fade out would keep the original on screen. */
    transition: none;
    animation: ${raw(HOLD_ANIMATION)} 0.25s 4s forwards;
  }
  .stage > iframe[data-translation-hold]:fullscreen,
  .stage > iframe[data-translation-hold][data-pseudo-fullscreen],
  html.reading-fullscreen .stage > iframe#deck[data-translation-hold] {
    opacity: 1;
    filter: brightness(0);
  }
  @keyframes ${raw(HOLD_ANIMATION)} {
    to {
      opacity: 1;
      filter: none;
    }
  }
  @media print, (prefers-reduced-motion: reduce) {
    .stage > iframe {
      transition: none;
    }
  }
  @media print {
    .stage > iframe[data-translation-hold] {
      opacity: 1;
      filter: none;
      animation: none;
    }
  }
  /*
   * The translation notice is one quiet line under the seek bar, so that it
   * covers nothing. The line is kept from the start while a translation is
   * expected, and shows blank until it has something to say, so that it moves
   * nothing when it speaks. Full screen has no such line: the slides carry
   * their own label there.
   */
  [data-viewer-translation][hidden] {
    display: none;
  }
  [data-viewer-translation] .viewer-notice {
    display: flex;
    flex-wrap: nowrap;
    align-items: center;
    justify-content: flex-start;
    gap: 0 12px;
    min-height: 44px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
  }
  [data-viewer-translation] .viewer-notice button {
    flex: none;
    min-height: 40px;
    padding: 0 14px;
    font-size: var(--text-note);
  }
  [data-viewer-translation] .viewer-notice p {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin: 0;
    font-size: var(--text-note);
    font-weight: 400;
    color: var(--muted-foreground);
  }
  [data-viewer-translation] .viewer-notice p span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  [data-viewer-translation] .viewer-notice p svg {
    flex: none;
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  [data-viewer-translation] .viewer-notice[data-idle] {
    visibility: hidden;
  }
  /* Later pages appear at once, as pages of slides with no translation do. */
  .stage > iframe[data-translation-turned] {
    transition: none;
  }
  /* Slides that are not run (an article preview of slides not yet public). */
  .stage > .deck-cover {
    margin: 0;
    max-height: calc(100dvh - 230px);
  }
  /* The viewer's stage keeps no line: where the slides are is plain there. */
  .stage > .deck-cover::after {
    display: none;
  }
  .stage > iframe:fullscreen {
    max-height: none;
  }
  .stage > iframe[data-focused-first] {
    outline: none;
  }
  /*
   * Where the browser has no Fullscreen API for an iframe (iPhone Safari),
   * the deck fills the window instead, with a button of its own to leave.
   */
  .stage > iframe[data-pseudo-fullscreen]:not(:fullscreen),
  .viewer-layout .stage > iframe[data-pseudo-fullscreen]:not(:fullscreen) {
    position: fixed;
    inset: 0;
    z-index: 1000;
    width: 100%;
    height: 100%;
    max-height: none;
    aspect-ratio: auto;
  }
  .viewer .note-undo-toast:not([hidden]) {
    z-index: 1002;
    top: auto;
    right: auto;
    margin: 0;
    border: 0;
  }
  .fullscreen-exit {
    position: fixed;
    top: max(8px, env(safe-area-inset-top));
    right: max(8px, env(safe-area-inset-right));
    z-index: 1001;
    min-height: 44px;
    padding: 0 16px;
    border: 0;
    border-radius: var(--radius-full);
    background: var(--primary);
    color: var(--primary-foreground);
    font: 700 var(--text-note) / 1.4 var(--font-head);
    cursor: pointer;
  }
  .fullscreen-exit[hidden] {
    display: none;
  }
  /* The title and author on the left, the three actions on the right. */
  .viewer-head {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px 16px;
    margin-top: 16px;
  }
  .viewer-title {
    flex: 1 1 320px;
    min-width: 0;
  }
  .viewer-title h1 {
    margin: 0;
    font-size: var(--text-small);
    line-height: 1.4;
  }
  /*
   * The events under the title, one line each: the community's logo, the
   * event, "presented at", the community. The logo's own rules live with the
   * community pages, so the few it needs here are repeated.
   */
  .viewer-events {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
    font-size: var(--text-note);
  }
  .viewer-event {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    min-height: 32px;
    overflow-wrap: anywhere;
  }
  .viewer-event-name {
    font-weight: 700;
    font-family: var(--font-head);
  }
  .viewer-event-dot {
    color: var(--muted-foreground);
  }
  .viewer-event .community-logo,
  .related-link-card .community-logo {
    display: grid;
    place-items: center;
    flex: none;
    box-sizing: border-box;
    border-radius: 22%;
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1;
    object-fit: cover;
    overflow: hidden;
  }
  .viewer-event .community-logo {
    width: 28px;
    height: 28px;
    font-size: var(--text-note);
  }
  .related-link-card .community-logo {
    width: 48px;
    height: 48px;
    font-size: 22px;
  }
  .viewer-author {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin: 8px 0 0;
  }
  .viewer-author .author-link {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    text-decoration: none;
    font: 700 var(--text-label) / 1.4 var(--font-head);
  }
  .end-follow .author-face,
  .viewer-author .author-face {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    width: 36px;
    height: 36px;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
    line-height: 1.2;
    text-transform: uppercase;
  }
  .end-follow .author-face img,
  .viewer-author .author-face img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* A secondary pill. Following is the quieter form. */
  .viewer-author a:is([data-viewer-relation='follow'], [data-follow-handle]),
  .viewer-author a[data-login-prompt='follow'] {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    min-height: 44px;
    padding: 8px 18px;
    border: var(--line) solid var(--input);
    border-radius: var(--radius-full);
    background: var(--background);
    color: var(--foreground);
    font: 700 var(--text-note) / 1.2 var(--font-head);
    text-decoration: none;
  }
  .viewer-author
    a:is(
      [data-viewer-relation='follow'],
      [data-follow-handle]
    )[data-following='true'] {
    background: var(--on);
  }
  @media (hover: hover) {
    .viewer-author
      a:is(
        [data-viewer-relation='follow'],
        [data-follow-handle],
        [data-login-prompt='follow']
      ):not([data-following='true']):hover {
      background: var(--primary);
      color: var(--primary-foreground);
    }
  }
  .viewer-author
    a:is([data-viewer-relation='follow'], [data-follow-handle])[hidden] {
    display: none;
  }
  .viewer-author
    a:is([data-viewer-relation='follow'], [data-follow-handle])[aria-busy] {
    opacity: 0.6;
  }
  .viewer-description {
    max-width: 40em;
    margin: 16px 0 0;
    white-space: pre-line;
  }
  .viewer-vertical-trigger,
  .viewer-fullscreen-trigger,
  .sticky-trigger {
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border-radius: var(--radius-full);
  }
  .sticky-trigger[data-has-note],
  .sticky-trigger[data-has-note]:hover {
    background: var(--foreground);
    color: var(--background);
  }
  .sticky-trigger[hidden] {
    display: none;
  }
  .viewer-vertical-trigger::before,
  .viewer-fullscreen-trigger::before {
    content: '';
    width: 20px;
    height: 20px;
    background: currentColor;
  }
  .viewer-fullscreen-trigger::before {
    mask: url('/fullscreen.svg') center / contain no-repeat;
  }
  /* Only on the pages of slides on other sites: a round button, with its word
     read out and not shown. */
  .viewer-layout[data-side] :is(.sticky-mark, .share-mark) {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linejoin: round;
  }
  .viewer-layout[data-side] .share-mark {
    display: none;
  }
  .viewer-layout[data-side] .sticky-trigger > span {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .sticky-dialog:has(.note-menu:not([hidden])) {
    overflow: visible;
  }
  .sticky-dialog {
    box-sizing: border-box;
    margin: auto;
    width: min(880px, calc(100% - 32px));
    max-width: none;
    max-height: calc(100dvh - 32px);
    padding: 0;
    border: 0;
    background: transparent;
    align-items: center;
    gap: 16px;
    color: var(--card-foreground);
  }
  /* Like the end card: the slide darkens and blurs behind the note. */
  .sticky-dialog::backdrop {
    background: color-mix(in srgb, var(--primary) 55%, transparent);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
  }
  .viewer:has(.sticky-dialog[open]) iframe#deck {
    filter: blur(4px);
  }
  /* On a wide screen the note sits over the middle of the slide. */
  .sticky-dialog[data-placed] {
    margin: 0;
    inset: auto;
    left: var(--sticky-left);
    top: calc(var(--sticky-top) - var(--note-lift, 0px));
  }
  /* There, like the end card, only the slide's frame darkens and blurs; the
     rest of the page stays as it is behind a clear backdrop. */
  .sticky-dialog[data-placed]::backdrop {
    background: transparent;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .viewer:has(.sticky-dialog[data-placed][open]) .stage {
    position: relative;
    overflow: clip;
  }
  .viewer:has(.sticky-dialog[data-placed][open]) .stage::after {
    content: '';
    position: absolute;
    inset: 0;
    z-index: 5;
    background: color-mix(in srgb, var(--primary) 55%, transparent);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
  }
  .sticky-dialog[open] {
    display: flex;
    flex-direction: column;
  }
  /* The actions wrap onto a row of their own on a narrow screen. */
  .viewer-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .viewer-reading {
    display: contents;
  }
  .viewer-vertical-trigger {
    display: none;
  }
  .viewer-vertical-trigger::before {
    mask: url('/vertical-reading.svg') center / contain no-repeat;
  }
  html.reading-fullscreen .stage > iframe#deck {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    max-height: none;
    aspect-ratio: auto;
    z-index: 1003;
  }
  html.reading-fullscreen .viewer-page-label {
    visibility: hidden;
  }
  .fullscreen-screen {
    position: fixed;
    inset: 0;
    z-index: 1004;
    pointer-events: none;
  }
  .fullscreen-backdrop {
    position: absolute;
    inset: 0;
    pointer-events: auto;
    background: transparent;
    z-index: 1;
  }
  .fullscreen-menu-button {
    z-index: 2;
    position: absolute;
    right: calc(4px + env(safe-area-inset-right));
    top: calc(6px + env(safe-area-inset-top));
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--primary) 88%, transparent);
    color: var(--primary-foreground);
    pointer-events: auto;
  }
  .fullscreen-menu {
    position: absolute;
    z-index: 2;
    right: calc(4px + env(safe-area-inset-right));
    top: calc(6px + 44px + 6px + env(safe-area-inset-top));
    pointer-events: auto;
    min-width: 220px;
    max-width: calc(100vw - 16px);
    padding: 6px;
    border: var(--line) solid var(--foreground);
    border-radius: var(--radius);
    background: var(--card);
    color: var(--foreground);
  }
  .fullscreen-menu [role='menuitem'] {
    display: block;
    width: 100%;
    min-height: 44px;
    padding: 0 16px;
    text-align: left;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: 700 var(--text-note) / 1.4 var(--font-head);
  }
  .fullscreen-menu-button:focus-visible,
  .fullscreen-turn:focus-visible {
    outline: 2px solid var(--primary-foreground);
    outline-offset: 2px;
  }
  .fullscreen-turns {
    position: absolute;
    left: max(12px, env(safe-area-inset-left));
    bottom: max(12px, env(safe-area-inset-bottom));
    display: flex;
    align-items: center;
    gap: 8px;
    pointer-events: auto;
  }
  .fullscreen-turn {
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--primary) 88%, transparent);
    color: var(--primary-foreground);
  }
  .fullscreen-turn svg,
  .fullscreen-menu-button svg {
    display: block;
  }
  .reading-switch svg {
    width: 20px;
    height: 20px;
    display: block;
  }
  html.reading-fullscreen,
  html.reading-open {
    overflow: hidden;
  }
  .reading-screen {
    position: fixed;
    inset: 0;
    /* Cover the site header and viewer notices, including the undo toast at 1002. */
    z-index: 1003;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    background: var(--background);
  }
  .reading-page-number {
    position: absolute;
    right: 12px;
    bottom: 12px;
    z-index: 2;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    height: 24px;
    padding: 0 10px;
    border-radius: var(--radius-full);
    background: color-mix(in srgb, var(--background) 90%, transparent);
    color: var(--muted-foreground);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .reading-page-number[hidden],
  .fullscreen-backdrop[hidden],
  .fullscreen-menu[hidden],
  .fullscreen-turns[hidden],
  .fullscreen-screen[hidden],
  .reading-screen[hidden] {
    display: none;
  }
  .reading-header {
    box-sizing: border-box;
    flex: 0 0 56px;
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 0 4px;
    border-bottom: 1px solid var(--border);
  }
  .reading-translation-slot {
    flex: 0 0 44px;
    height: 44px;
  }
  .reading-translation-button,
  .reading-switch,
  .reading-back {
    flex: none;
    width: 44px;
    height: 44px;
    display: grid;
    place-items: center;
    padding: 0;
    border: 0;
    background: transparent;
    color: inherit;
  }
  .reading-translation-button {
    position: relative;
    border-radius: var(--radius-full);
    cursor: pointer;
  }
  .reading-translation-button[aria-pressed='true']::after {
    content: '';
    position: absolute;
    inset: 4px;
    border: var(--line) solid currentColor;
    border-radius: inherit;
  }
  .reading-translation-notice {
    height: 24px;
    line-height: 24px;
    font-size: var(--text-note);
    color: var(--muted-foreground);
    white-space: nowrap;
  }
  .reading-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--text-note);
    font-weight: 700;
    font-family: var(--font-head);
  }
  .reading-page {
    position: relative;
    margin: 0 0 12px;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    background: var(--secondary);
  }
  .reading-frame {
    pointer-events: none;
    position: absolute;
    top: 0;
    left: 0;
    width: ${READING_FRAME_WIDTH}px;
    height: ${READING_FRAME_HEIGHT}px;
    transform-origin: 0 0;
    transform: scale(var(--reading-scale, 0.28));
    border: 0;
  }
  @media screen {
    .viewer-title h1[data-translation-hold],
    .viewer-description[data-translation-hold],
    [data-article-translation][data-translation-hold] [data-article-piece],
    [data-article-translation] [data-article-piece][data-translation-hold],
    .reading-frame[data-translation-hold] {
      opacity: 0;
      transition: none;
    }
    .viewer-title h1[data-translation-hold],
    .viewer-description[data-translation-hold],
    [data-article-translation][data-translation-hold] [data-article-piece],
    [data-article-translation] [data-article-piece][data-translation-hold],
    .reading-frame[data-translation-hold][data-reading-hold-started] {
      animation: ${raw(HOLD_ANIMATION)} 0s ${READING_TRANSLATION_HOLD_MS}ms
        forwards;
    }
  }
  .reading-frame[data-verifying] {
    visibility: hidden;
  }
  .reading-probe {
    position: absolute;
    top: 0;
    left: 0;
    width: ${READING_FRAME_WIDTH}px;
    height: ${READING_FRAME_HEIGHT}px;
    border: 0;
    visibility: hidden;
    pointer-events: none;
  }
  .reading-pages {
    padding: 12px 16px 56px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
  }
  .viewer-actions button[hidden] {
    display: none;
  }
  /* The copy label changes in place. Pressing its row keeps the same bounds. */
  .share-menu button:is([data-copy], [data-viewer-copy]):active {
    transform: none;
  }
  /* Read out, not shown: the pressed button already says it. */
  .action-menu .share-status {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
  }
  .action-menu .mute-item {
    display: flex;
    align-items: center;
    white-space: nowrap;
  }
  /* Beside the state, the action must read as something to press. */
  .action-menu [data-mute-status] {
    padding-left: 12px;
    color: var(--muted-foreground);
  }
  .action-menu .mute-item a[data-muted='true'] {
    width: auto;
    margin-left: auto;
    font-weight: 700;
    text-decoration: underline;
  }
  .viewer-lists-anchor {
    display: block;
    grid-area: cites;
    width: 1px;
    height: 1px;
    pointer-events: none;
  }
  [data-reader-lists]:empty {
    display: none;
  }
  .citations h2 {
    margin: 56px 0 16px;
  }
  /*
   * The other talks of the same event and community, under the whole
   * layout: the heading with the way to the whole beside it, then the cards.
   */
  .viewer-talks-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0 16px;
    margin: 56px 0 16px;
  }
  .viewer-talks-head h2 {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .viewer-talks-head a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-size: var(--text-note);
  }
  .citations-more {
    margin: 16px 0 0;
    color: var(--muted-foreground);
    font-size: var(--text-note);
  }
  /*
   * Where the parts go. The markup has one order: slide, title and actions,
   * the side (author, description, related links, citations), then the
   * article. On a screen 760px wide or narrower the stack takes the side's
   * parts one by one and puts the article before the citations.
   */
  .viewer-layout[data-side] {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'slide'
      'nav'
      'title'
      'author'
      'desc'
      'links'
      'article'
      'cites'
      'citedby';
  }
  .viewer-side {
    display: contents;
  }
  .viewer-layout[data-side] > .stage {
    grid-area: slide;
  }
  .viewer-page-controls {
    display: flex;
    align-items: center;
    height: 48px;
  }
  .viewer-page-controls > button {
    display: grid;
    place-items: center;
    flex: 0 0 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--foreground);
    cursor: pointer;
  }
  .viewer-page-controls svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* The line goes the radius of the thumb, 9px, past the track at each end, and
     leaves the same 10px to what stands beside it. */
  .viewer-seek-space {
    position: relative;
    flex: 1;
    min-width: 0;
    margin-inline: 19px;
  }
  .viewer-seek {
    display: flex;
    align-items: center;
    height: 44px;
    cursor: pointer;
    touch-action: none;
  }
  .viewer-seek-tab {
    position: absolute;
    left: var(--x);
    bottom: calc(50% - 4px);
    /* Not transform: a button's pressed state scales it with transform, which
       would drop a translateX here and throw the tab 14px to the right. */
    translate: -50% 0;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--muted-foreground);
    cursor: pointer;
  }
  .viewer-seek-tab[data-current] {
    color: var(--foreground);
  }
  .viewer-seek-tab::after,
  .viewer-seek-tab[data-merged]::before {
    content: '';
    position: absolute;
    bottom: 5px;
    left: 10px;
    width: 8px;
    height: 10px;
    background: currentColor;
  }
  .viewer-seek-tab[data-merged]::before {
    transform: translate(4px, -2px);
  }
  .viewer-seek-tab:focus-visible,
  .viewer-seek:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
    border-radius: 4px;
  }
  .viewer-seek-line {
    /* Reaches past the track by the thumb's radius at each end, so the line
       starts at the thumb's edge and a tab at either end does not hang off
       the line's middle. The pointer still maps the track alone. */
    flex: none;
    width: calc(100% + 18px);
    margin-inline: -9px;
    height: 3px;
    /* 30% black: over the disc of a reader it stays apart from what is read. */
    background: color-mix(in srgb, var(--foreground) 30%, transparent);
  }
  .viewer-seek[hidden] {
    display: none;
  }
  .viewer-seek-fill {
    display: block;
    position: relative;
    /* Starts 9px before the track: its end is at --seek of the track. */
    width: calc(9px + var(--seek, 0) * (100% - 18px));
    height: 100%;
    background: var(--foreground);
  }
  .viewer-seek-fill::after {
    content: '';
    position: absolute;
    right: 0;
    top: 50%;
    transform: translate(50%, -50%);
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--foreground);
  }
  .viewer-page-label {
    min-width: calc(var(--label-chars, 0) * 1ch);
    text-align: right;
    font: 700 var(--text-note) / 1 var(--font-head);
    font-variant-numeric: tabular-nums;
  }
  @media (max-width: 760px) {
    .viewer-screens .viewer-vertical-trigger:not([hidden]) {
      display: inline-grid;
    }
    .viewer-screens .viewer-fullscreen-trigger {
      display: none;
    }
    .viewer-page-label {
      font-size: 13px;
    }
  }
  .viewer-layout > .viewer-head {
    grid-area: title;
  }
  .viewer-side > .viewer-author {
    grid-area: author;
  }
  .viewer-side > .viewer-description {
    grid-area: desc;
  }
  .viewer-side > .related-links {
    grid-area: links;
  }
  .viewer-side > [data-reader-lists='cites'] {
    grid-area: cites;
  }
  .viewer-side > [data-reader-lists='cited-by'] {
    grid-area: citedby;
  }
  .viewer-layout > .viewer-article {
    grid-area: article;
  }
  /* A grid item is not a block: keep the long words inside the column. */
  .viewer-layout > *,
  .viewer-side > * {
    min-width: 0;
  }
  /*
   * Wider than 760px: the wide layout, at most 1600px across and centered.
   * The slides span that width with square corners; under them the title
   * and the article stand on the left, and the side (author, description,
   * related links, citations) stays in view on the right. With nothing for
   * the side but the author (data-side="false"), the right column stays
   * empty, so the title starts at the same left edge on every slide.
   */
  @media (min-width: 761px) {
    main:has(.viewer-layout[data-side]) {
      max-width: 1600px;
      margin-inline: auto;
      padding-inline: 0;
    }
    main:has(.viewer-layout[data-side]) .viewer-notice,
    main:has(.viewer-layout[data-side]) .viewer-talks {
      margin-inline: var(--pad);
    }
    .viewer-layout[data-side] {
      padding-inline: var(--pad);
      column-gap: 32px;
    }
    /*
     * The page's top padding keeps the slides off the header's rule. The
     * height cap takes those 24px back, so the title row stays where it was
     * on the first screen.
     */
    .viewer-layout[data-side] > .stage {
      margin: 0 calc(-1 * var(--pad));
    }
    .viewer-layout[data-side] .stage > iframe:not(:fullscreen),
    .viewer-layout[data-side] .stage > .deck-cover {
      max-height: calc(100vh - 254px);
      max-height: calc(100dvh - 254px);
    }
    .viewer-layout[data-side='true'] {
      grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
      grid-template-rows: auto auto auto 1fr;
      grid-template-areas:
        'slide slide'
        'nav nav'
        'title side'
        'article side';
    }
    .viewer-layout[data-side='true'] .viewer-side {
      display: block;
      grid-area: side;
      align-self: start;
      position: sticky;
      top: 16px;
      margin-top: 16px;
      max-height: calc(100vh - 32px);
      max-height: calc(100dvh - 32px);
      overflow-y: auto;
    }
    .viewer-layout[data-side='true'] > .viewer-article {
      margin-top: 8px;
    }
    .viewer-layout[data-side='true'] .viewer-side > .viewer-author {
      margin-top: 0;
    }
    .viewer-layout .viewer-side > .related-links {
      margin-top: 24px;
    }
    .viewer-layout .viewer-side .citations h2 {
      margin-top: 32px;
    }
    /* Beside the article, the side holds one card across, as wide as the column. */
    .viewer-layout .viewer-side .deck-grid-4 {
      grid-template-columns: minmax(0, 1fr);
      gap: 16px;
    }
    /*
     * No side: the same left column, with the author under the title. The
     * title row spans both columns, so the actions sit at the right edge.
     */
    .viewer-layout[data-side='false'] .viewer-lists-anchor {
      grid-area: author;
      align-self: end;
    }
    .viewer-layout[data-side='false'] {
      grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
      grid-template-areas:
        'slide slide'
        'nav nav'
        'title title'
        'author .'
        'article .';
    }
  }
  @media (max-width: 599px) {
    .page.viewer {
      padding-top: 0;
    }
    /* With no top padding, the notice would touch the header. */
    .viewer-notice {
      margin-top: 16px;
    }
    /* The stage runs edge to edge. */
    .stage {
      margin: 0 calc(-1 * var(--pad));
    }
    /*
     * The actions sit in a row of their own, from the left edge. A menu
     * hangs from that row, not from its button, so it stays on the screen.
     */
    .viewer-actions {
      position: relative;
      flex-basis: 100%;
    }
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
    /* A long item wraps instead of widening the menu past the screen. */
    .action-menu .menu-items a,
    .action-menu .menu-items button {
      white-space: normal;
    }
    .action-menu .mute-item {
      white-space: normal;
    }
  }
  .stage:has(> .end-card) {
    position: relative;
    /* The blurred frame's soft edge must not bleed outside the stage. */
    overflow: clip;
  }
  .end-card {
    position: absolute;
    inset: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    /* A long memo makes it higher than the slides: then from its top on. */
    justify-content: safe center;
    gap: 14px;
    padding: 16px;
    overflow: auto;
    box-sizing: border-box;
    background: color-mix(in srgb, var(--primary) 55%, transparent);
    color: var(--primary-foreground);
    -webkit-backdrop-filter: blur(4px);
    backdrop-filter: blur(4px);
    animation: end-fade 0.2s ease-out;
  }
  .end-card [hidden],
  .end-card[hidden],
  .end-follow[hidden] {
    display: none;
  }
  @supports not (
    (backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))
  ) {
    .end-card,
    .sticky-dialog::backdrop,
    .viewer:has(.sticky-dialog[data-placed][open]) .stage::after {
      background: color-mix(in srgb, var(--primary) 95%, transparent);
    }
  }
  .viewer[data-end-card-open] iframe#deck {
    filter: blur(4px);
  }
  .end-card-name {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
  }
  .end-note {
    width: min(880px, calc(100% - 28px));
    margin-bottom: calc(2 * var(--note-lift, 0px));
    pointer-events: none;
  }
  .end-note > * {
    pointer-events: auto;
  }
  .end-actions,
  .end-follow,
  .end-posts {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .end-share-label {
    margin-left: 18px;
    font: 700 var(--text-note) / 1 var(--font-head);
  }
  .sticky-close,
  .end-card a,
  .end-close {
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    min-height: 44px;
    box-sizing: border-box;
  }
  .end-card a {
    color: inherit;
    border: var(--line) solid currentColor;
    border-radius: var(--radius-full);
  }
  .end-follow a {
    padding: 0 18px;
    font: 700 var(--text-note) / 1 var(--font-head);
    white-space: nowrap;
  }
  .end-follow .author-face {
    color: var(--foreground);
    width: 44px;
    height: 44px;
    flex: none;
  }
  .end-posts a {
    width: 44px;
  }
  .end-posts svg {
    width: 19px;
    fill: currentColor;
  }
  .end-card .note-card,
  .end-actions {
    animation: end-rise 0.2s ease-out;
  }
  @keyframes end-rise {
    from {
      transform: translateY(4%);
    }
  }
  @keyframes end-fade {
    from {
      opacity: 0;
    }
  }
  /* The card, its buttons and its close button are 356px high. The slides are
     383px in a window 961px wide and 405px in one 601px high; in a smaller one
     the card takes the whole screen (F48-AC88). */
  @media (max-width: 960px), (max-height: 600px) {
    /* Like the end card, the note sits near the bottom of the screen, where a
       thumb reaches the memo: the dialog keeps the end card's bottom padding,
       so both cards land at the same place. */
    .sticky-dialog:not([data-placed]) {
      margin-top: auto;
      margin-bottom: calc(
        max(28px, env(safe-area-inset-bottom)) + var(--note-lift, 0px)
      );
    }
    .end-card {
      position: fixed;
      z-index: 50;
      flex-direction: column;
      justify-content: flex-start;
      gap: 16px;
      padding: 16px 16px
        calc(max(28px, env(safe-area-inset-bottom)) + var(--note-lift, 0px));
    }
    /* A short but wide window also lands here: keep the same 880px column as
       the sticky dialog and the list's note rather than stretch the card across
       the screen. */
    .end-actions {
      margin-top: auto;
      width: min(880px, 100%);
      align-self: center;
      flex: none;
      flex-direction: row;
      align-items: center;
      justify-content: flex-end;
      gap: 8px;
    }
    .end-follow {
      flex: 1;
      gap: 8px;
    }
    .end-follow a {
      flex: 1;
    }
    .end-posts {
      gap: 8px;
    }
    .end-note {
      margin-bottom: 0;
      width: min(880px, 100%);
      align-self: center;
      flex: none;
    }
    .end-card .note-card,
    .end-actions,
    .end-close {
      animation: end-mobile-rise 0.2s ease-out;
    }
    @keyframes end-mobile-rise {
      from {
        transform: translateY(24px);
      }
    }
  }
  @media (max-width: 359px) {
    .end-share-label {
      display: none;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .end-card,
    .end-card .note-card,
    .end-actions,
    .end-close {
      animation: none;
    }
  }
</style>`
