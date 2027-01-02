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
  .viewer .source-open {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 20px;
    border-radius: var(--radius-full);
    background: var(--primary);
    color: var(--primary-foreground);
    font: 700 var(--text-label) / 1.4 var(--font-head);
    text-decoration: none;
  }
  /* Related links, one under another and all in one form (F27-AC93): the sign of the
     kind, the title, and under that the site or the community. They are words, which
     go along the reader's disc as those above them do. */
  .related-links {
    --sign: 34px;
    margin: 20px 0 0;
  }
  .related-links ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .related-links li {
    position: relative;
    box-sizing: border-box;
    min-height: 48px;
    padding: 6px 0 10px var(--sign);
    font: 700 var(--text-label) / 1.5 var(--font-head);
    overflow-wrap: anywhere;
    word-break: auto-phrase;
    line-break: strict;
  }
  /* Both links are words, and can be pressed within 44px each way: what the letters do
     not take is over the sign, the site and the room between the rows, and neither
     comes over the other. */
  .related-link,
  .related-link-page {
    position: relative;
    margin-right: -12px;
    padding: 12px 12px 12px 0;
  }
  .related-link {
    margin-left: calc(-1 * var(--sign));
    padding-left: var(--sign);
    text-decoration-thickness: 1.5px;
    text-underline-offset: 4px;
  }
  .related-link .link-icon {
    position: absolute;
    top: 12px;
    left: 0;
    width: 22px;
    height: 22px;
  }
  .related-link-under,
  .related-link-more {
    margin: 0;
    color: var(--muted-foreground);
    font: var(--text-note) / 1.6 var(--font-sans);
  }
  /* The way to the slides that carry the same link. */
  .related-link-more {
    margin-bottom: 17px;
  }
  .related-link-page {
    padding-block: 6px 21px;
  }
  .related-link + .related-link-more {
    margin-top: 18px;
  }
  /* A post on X stands in the place of the link to it, once it is there. */
  .related-links li:has(> .x-post) {
    max-width: 550px;
  }
  .x-post {
    display: block;
    width: calc(100% + var(--sign));
    margin-left: calc(-1 * var(--sign));
    border: 0;
  }
  .related-links
    li:has(> .x-post:not([height='1']))
    :is(.related-link, .related-link-under) {
    display: none;
  }
  /* What the author is told above slides readers cannot see. */
  ${raw(viewerNoticeCss)} .viewer-notice form {
    margin: 0;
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
   * What translates the slides is one mark in the row of their pages, so that it
   * takes nothing from them. Its place is kept from the start while a translation is
   * expected, so that nothing in the row moves when it comes. A page whose words are
   * long in coming has it pulse. Full screen has no mark: the slides carry their own
   * label there.
   */
  .translation-mark {
    flex: none;
  }
  /* The vertical reading over it has a switch and a notice of its own. */
  .translation-mark[data-idle] > .translation-switch,
  html:is(.reading-open, .reading-fullscreen) .translation-mark {
    visibility: hidden;
  }
  .translation-switch:not([hidden]) {
    display: grid;
  }
  .translation-switch {
    position: relative;
    place-items: center;
    width: 44px;
    height: 44px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background: none;
    color: inherit;
  }
  .translation-switch svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 2.4;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* What it stands for, in words, the first time that one reads a translation
     (F50-AC284). They are under the end of the row, clear of the title, and go with
     their animation. Nothing moves for them. */
  .translation-words {
    position: absolute;
    z-index: 1;
    top: calc(100% - 6px);
    right: 0;
    padding: 4px 10px;
    border-radius: var(--radius-full);
    background: var(--primary);
    color: var(--primary-foreground);
    font: 700 12px / 1 var(--font-head);
    white-space: nowrap;
    pointer-events: none;
    animation: translation-words 3.4s;
  }
  @keyframes translation-words {
    0%,
    100% {
      opacity: 0;
    }
    6%,
    94% {
      opacity: 1;
    }
  }
  .translation-mark[data-waiting] svg {
    animation: translation-wait 1.4s ease-in-out infinite;
  }
  @keyframes translation-wait {
    50% {
      opacity: 0.25;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    /* Pale (F50-AC280), and yet with a contrast of 3 on a disc of any colour. */
    .translation-mark[data-waiting] svg {
      animation: none;
      opacity: 0.6;
    }
    /* The button of the first translation cannot be pressed yet, which is no reason
       to make it paler a second time. */
    .translation-mark[data-waiting] > .translation-switch:disabled {
      opacity: 1;
    }
  }
  /* Crossed out while the slides are in their own words, also where they are read one
     page under another. The line runs between the two letters, or it would hide them. */
  :is(.translation-switch, .reading-translation-button)[aria-pressed='false']
    svg {
    mask: linear-gradient(
      to bottom right,
      currentColor calc(50% - 2.8px),
      transparent 0 calc(50% + 2.8px),
      currentColor 0
    );
  }
  :is(
      .translation-switch,
      .reading-translation-button
    )[aria-pressed='false']::after {
    content: '';
    position: absolute;
    top: calc(50% - 1.2px);
    left: calc(50% - 15px);
    width: 30px;
    height: 2.4px;
    border-radius: 2px;
    background: currentColor;
    rotate: -45deg;
  }
  /* The line over a list whose titles are translated. Its place is kept in the same way. */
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
  .viewer-title h1 {
    margin: 0;
    font-size: var(--text-medium);
    line-height: 1.3;
  }
  .viewer-author .author-face {
    position: relative;
    display: grid;
    place-items: center;
    flex: none;
    overflow: hidden;
    border-radius: var(--radius-full);
    background: var(--secondary);
    color: var(--foreground);
    font: 700 var(--text-note) / 1.2 var(--font-head);
    text-transform: uppercase;
  }
  /* On a disc, whose colour a grey would sink into. */
  .viewer-author .author-face {
    background: var(--background);
    font-weight: 800;
  }
  .viewer-author .author-face > :is(img, canvas) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  /* What was handed over goes with the picture of the page: it may be gone by now. */
  main .author-face:not(:has(> img:not([hidden]))) > canvas {
    display: none;
  }
  .viewer-description {
    margin: 12px 0 0;
    white-space: pre-line;
  }
  .viewer-vertical-trigger,
  .viewer-fullscreen-trigger {
    display: inline-grid;
    place-items: center;
    width: 44px;
    min-height: 44px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
  }
  /* Also under the pointer, where a button of its kind is filled. */
  .viewer-screens :is(.viewer-vertical-trigger, .viewer-fullscreen-trigger) {
    background: none;
    color: var(--foreground);
  }
  .screen-mark {
    width: 28px;
    height: 28px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* Colours that the reader chose take that of a background away. */
  @media (forced-colors: active) {
    :is(
        .translation-switch,
        .reading-translation-button
      )[aria-pressed='false']::after {
      background: ButtonText;
    }
  }
  /* The actions wrap onto a row of their own on a narrow screen. */
  .viewer-reading {
    display: contents;
  }
  .viewer-vertical-trigger {
    display: none;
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
  .fullscreen-screen {
    position: fixed;
    inset: 0;
    z-index: 1004;
    pointer-events: none;
  }
  .window-edges {
    display: none;
  }
  /* For a moment, and on an iPhone alone (window-edges-client.ts). As low and as faint as
     something may be for Safari to see it, over all that fills the window. */
  @supports (-webkit-touch-callout: none) {
    .window-edges:not([hidden]) {
      display: contents;
    }
    .window-edges > i {
      position: fixed;
      z-index: 1005;
      inset: 0 0 auto;
      min-width: 12px;
      min-height: 12px;
      background-color: var(--background);
      opacity: 0.1;
      pointer-events: none;
    }
    .window-edges > :nth-child(2) {
      inset: auto 0 0;
    }
    /* A phone that is held sideways has room beside the window as well. */
    .window-edges > :nth-child(3) {
      inset: 0 auto 0 0;
    }
    .window-edges > :nth-child(4) {
      inset: 0 0 0 auto;
    }
    .window-edges[data-ground='stage'] > i {
      background-color: var(--stage);
    }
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
  :is(.fullscreen-menu-button, .reading-switch) svg {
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
    .reading-frame[data-translation-hold] {
      opacity: 0;
      transition: none;
    }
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
  /* In line with the links under it. */
  .notes-away > button {
    justify-content: flex-start;
  }
  /* The author of slides on another site has nothing else in it. */
  .more-menu:has(.notes-away[hidden]:only-child) {
    display: none;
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
  .viewer-seek:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: -2px;
    border-radius: 4px;
  }
  .viewer-seek-line {
    /* Reaches past the track by the thumb's radius at each end, so the thumb
       does not hang off the line at either end. The pointer still maps the track alone. */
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
  @media (max-width: 760px) {
    .viewer-screens .viewer-vertical-trigger:not([hidden]) {
      display: inline-grid;
    }
    .viewer-screens .viewer-fullscreen-trigger {
      display: none;
    }
  }
  @media (max-width: 599px) {
    .action-menu .mute-item {
      white-space: normal;
    }
  }
</style>`
