import { html, raw } from 'hono/html'
import { viewerNoticeCss } from './viewer-notice-style'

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
    font-size: 24px;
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
    border: 1px solid var(--border);
    border-radius: var(--radius-full);
    color: var(--foreground);
    text-decoration: none;
  }
  .related-link-kind {
    flex: none;
    font-size: 13px;
    font-weight: 700;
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
    font-size: 13px;
  }
  .related-link .link-icon {
    flex: none;
  }
  /* The way to the page of the slides that carry the same link. */
  .related-link-page {
    display: block;
    margin: 4px 16px 0;
    font-size: 13px;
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
    max-height: calc(100vh - 190px);
    max-height: calc(100dvh - 190px);
    border: 0;
    border-radius: var(--radius);
    background: var(--stage);
  }
  /* Slides that are not run (an article preview of slides not yet public). */
  .stage > .deck-cover {
    margin: 0;
    max-height: calc(100dvh - 190px);
  }
  /* The viewer's stage keeps no line: where the slides are is plain there. */
  .stage > .deck-cover::after {
    display: none;
  }
  .stage > iframe:fullscreen {
    max-height: none;
    border-radius: 0;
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
    border-radius: 0;
  }
  .fullscreen-exit {
    position: fixed;
    top: max(8px, env(safe-area-inset-top));
    right: max(8px, env(safe-area-inset-right));
    z-index: 1001;
    min-height: 44px;
    padding: 0 16px;
    border: 0;
    border-radius: 22px;
    background: var(--primary);
    color: var(--primary-foreground);
    font: inherit;
    font-size: 14px;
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
    font-size: 24px;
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
    font-size: 14px;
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
  }
  .viewer-event-dot {
    color: var(--muted-foreground);
  }
  .viewer-event .community-logo {
    display: grid;
    place-items: center;
    flex: none;
    box-sizing: border-box;
    width: 28px;
    height: 28px;
    border-radius: 22%;
    font-size: 14px;
    font-weight: 700;
    line-height: 1;
    object-fit: cover;
    overflow: hidden;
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
    font-size: 15px;
    font-weight: 700;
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
    padding: 9px 19px;
    border: 1px solid var(--input);
    border-radius: var(--radius-full);
    background: var(--background);
    color: var(--foreground);
    font: 600 15px/1.2 var(--font-sans);
    text-decoration: none;
  }
  .viewer-author
    a:is(
      [data-viewer-relation='follow'],
      [data-follow-handle]
    )[data-following='true'] {
    background: var(--secondary);
    color: var(--muted-foreground);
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
  .sticky-trigger {
    display: inline-grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border-radius: var(--radius-full);
  }
  .sticky-trigger[hidden] {
    display: none;
  }
  .sticky-trigger::before {
    content: '';
    width: 20px;
    height: 20px;
    background: currentColor;
    mask: url('/sticky-note.svg') center / contain no-repeat;
  }
  .sticky-dialog {
    box-sizing: border-box;
    margin: auto;
    width: min(420px, calc(100% - 32px));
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
    top: var(--sticky-top);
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
  .viewer-sticky-notes .sticky-paper {
    border: 1px solid var(--border);
    border-left: 8px solid var(--note-color);
    border-radius: 12px;
    background: var(--card);
  }
  .sticky-paper {
    box-sizing: border-box;
    max-width: 480px;
    padding: 16px;
  }
  .sticky-dialog[open] {
    display: flex;
    flex-direction: column;
  }
  /* The one note card, shared by the end card and the page note dialog so
     that both look and lay out the same. */
  .note-card {
    box-sizing: border-box;
    width: 100%;
    flex: none;
    aspect-ratio: 182 / 128;
    display: flex;
    flex-direction: column;
    padding: 16px;
    background: var(--card);
    color: var(--card-foreground);
    border: 1px solid var(--border);
    border-left: 8px solid var(--note-color);
    border-radius: 12px;
  }
  .note-card textarea {
    flex: 1;
    /* Three ruled lines stay visible when the card ratio leaves less room. */
    min-height: 84px;
    width: 100%;
    box-sizing: border-box;
    display: block;
    resize: none;
    border: none;
    border-radius: 0;
    padding: 0;
    color: inherit;
    font: 16px/28px var(--font-sans);
    background: repeating-linear-gradient(
      to bottom,
      transparent 0 27px,
      var(--border) 27px 28px
    );
  }
  /* The caret shows focus; the rules stay thin. */
  .note-card textarea:focus {
    outline: none;
  }
  .note-card-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    color: var(--muted-foreground);
    font-size: 13px;
  }
  /* The card ratio cannot hold the memo, colors and status on a tiny screen. */
  @media (max-width: 359px) {
    .note-card {
      aspect-ratio: auto;
    }
  }
  .viewer-sticky-notes .sticky-paper:not([hidden]) {
    display: grid;
    gap: 12px;
  }
  .sticky-paper :is(h2, .sticky-editing),
  .sticky-marks h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  .sticky-paper > label,
  .sticky-paper > p {
    margin: 0;
  }
  .sticky-paper textarea {
    box-sizing: border-box;
    resize: none;
    display: block;
    border-radius: 0;
  }
  .sticky-paper textarea:focus {
    border: 0;
    outline: 2px solid var(--foreground);
    outline-offset: 2px;
  }
  .sticky-paper fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .sticky-actions,
  .sticky-colors {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
  }
  .sticky-actions {
    justify-content: flex-end;
    gap: 8px;
  }
  .sticky-paper .sticky-actions {
    flex-wrap: nowrap;
  }
  .sticky-paper .sticky-actions button {
    width: auto;
    white-space: nowrap;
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
  .note-card[data-color='red'],
  .viewer-sticky-notes [data-color='red'] {
    --note-color: var(--community-red);
  }
  .sticky-colors input[value='red'] {
    background: var(--community-red);
  }
  .sticky-dialog[data-color='orange'],
  .note-card[data-color='orange'],
  .viewer-sticky-notes [data-color='orange'] {
    --note-color: var(--community-orange);
  }
  .sticky-colors input[value='orange'] {
    background: var(--community-orange);
  }
  .sticky-dialog[data-color='yellow'],
  .note-card[data-color='yellow'],
  .viewer-sticky-notes [data-color='yellow'] {
    --note-color: var(--community-yellow);
  }
  .sticky-colors input[value='yellow'] {
    background: var(--community-yellow);
  }
  .sticky-dialog[data-color='green'],
  .note-card[data-color='green'],
  .viewer-sticky-notes [data-color='green'] {
    --note-color: var(--community-green);
  }
  .sticky-colors input[value='green'] {
    background: var(--community-green);
  }
  .sticky-dialog[data-color='navy'],
  .note-card[data-color='navy'],
  .viewer-sticky-notes [data-color='navy'] {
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
    outline: 2px solid var(--ring);
    outline-offset: 4px;
  }
  .viewer-sticky-notes {
    flex: 1 1 100%;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .sticky-marks:not([hidden]),
  .sticky-mark {
    display: flex;
    align-items: center;
  }
  .sticky-marks {
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 12px;
  }
  .sticky-mark {
    position: relative;
    gap: 4px;
    padding: 0 12px;
    min-height: 44px;
    border: 1px solid var(--input);
    border-radius: var(--radius-full);
  }
  .sticky-mark button,
  .sticky-row-jump {
    position: absolute;
    inset: 0;
    width: 100%;
    border: 0;
    border-radius: inherit;
    background: transparent;
    cursor: pointer;
  }
  .sticky-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--note-color);
  }
  .viewer-sticky-notes summary {
    list-style: none;
    max-width: 100%;
  }
  .viewer-sticky-notes summary::-webkit-details-marker {
    display: none;
  }
  .viewer-sticky-notes ul {
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 0;
    list-style: none;
  }
  .viewer-sticky-notes li {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 12px;
    border-left: 8px solid var(--note-color);
  }
  .viewer-sticky-notes li + li {
    border-top: 1px solid var(--border);
  }
  .sticky-row-jump:focus-visible {
    outline-offset: -2px;
  }
  .sticky-content {
    flex: 1 1 12em;
    min-width: 0;
  }
  .sticky-content time {
    margin-inline-start: 8px;
    font-size: 13px;
    color: var(--muted-foreground);
  }
  .sticky-content p {
    margin: 0;
    white-space: pre-wrap;
  }
  .viewer-sticky-notes li .sticky-actions {
    align-self: flex-end;
    margin-inline-start: auto;
  }
  .viewer-sticky-notes li :is(.button-secondary, .button-danger) {
    position: relative;
    padding-inline: 12px;
    font-size: 14px;
  }
  /* The actions wrap onto a row of their own on a narrow screen. */
  .viewer-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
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
    font-weight: 600;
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
    font-size: 24px;
    font-weight: 700;
    line-height: 1.4;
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
    font-size: 24px;
    font-weight: 700;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .viewer-talks-head a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    font-size: 14px;
  }
  .citations-more {
    margin: 16px 0 0;
    color: var(--muted-foreground);
    font-size: 14px;
  }
  /*
   * Where the parts go. The markup has one order: slide, title and actions,
   * the side (author, description, related links, citations), then the
   * article. On a screen 760px wide or narrower the stack takes the side's
   * parts one by one and puts the article before the citations.
   */
  .viewer-layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas:
      'slide'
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
  .viewer-layout > .stage {
    grid-area: slide;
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
    main:has(.viewer-layout) {
      max-width: 1600px;
      padding-inline: 0;
    }
    main:has(.viewer-layout) .viewer-notice,
    main:has(.viewer-layout) .viewer-talks {
      margin-inline: 32px;
    }
    .viewer-layout {
      padding-inline: 32px;
      column-gap: 32px;
    }
    /*
     * The page's top padding keeps the slides off the header's rule. The
     * height cap takes those 24px back, so the title row stays where it was
     * on the first screen.
     */
    .viewer-layout > .stage {
      margin: 0 -32px;
    }
    .viewer-layout .stage > iframe:not(:fullscreen),
    .viewer-layout .stage > .deck-cover {
      max-height: calc(100vh - 214px);
      max-height: calc(100dvh - 214px);
    }
    .viewer-layout .stage > iframe {
      border-radius: 0;
    }
    .viewer-layout[data-side='true'] {
      grid-template-columns: minmax(0, 2fr) minmax(280px, 1fr);
      grid-template-rows: auto auto 1fr;
      grid-template-areas:
        'slide slide'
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
    .viewer-layout .viewer-side h2 {
      font-size: 18px;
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
    /* The stage runs edge to edge, so its corners are square. */
    .stage {
      margin: 0 -16px;
    }
    .stage > iframe {
      border-radius: 0;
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
    flex-direction: row-reverse;
    align-items: center;
    justify-content: center;
    gap: 28px;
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
  .note-stack {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
  }
  .end-note {
    width: min(420px, 55%);
    pointer-events: none;
  }
  .end-note > * {
    pointer-events: auto;
  }
  .sticky-paper textarea {
    width: 100%;
    min-height: 0;
    border: none;
    padding: 0;
    color: inherit;
    font: 16px/28px var(--font-sans);
    background: repeating-linear-gradient(
      to bottom,
      transparent 0 27px,
      var(--border) 27px 28px
    );
  }
  .end-actions,
  .end-follow,
  .end-posts {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .end-actions {
    flex-direction: column;
    align-items: flex-start;
  }
  .end-share-label {
    font-size: 13px;
    font-weight: 600;
  }
  .sticky-close,
  .end-card a,
  .end-close {
    color: inherit;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    min-height: 44px;
    box-sizing: border-box;
  }
  .end-card a {
    border: 1px solid currentColor;
    border-radius: var(--radius-full);
  }
  .end-follow a {
    padding: 0 14px;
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
  /* Quieter than the share buttons: the same 44px circle, with a fainter,
     thinner outline. The cross is drawn, so it sits at the circle's centre
     whatever the font. */
  .end-close,
  .sticky-close {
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
  .end-close:hover,
  .sticky-close:hover,
  .end-close:focus-visible,
  .sticky-close:focus-visible {
    opacity: 1;
  }
  .end-close svg,
  .sticky-close svg {
    display: block;
    width: 14px;
    height: 14px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.5;
    stroke-linecap: round;
  }
  .end-page,
  .sticky-page {
    position: absolute;
    right: 16px;
    bottom: 16px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: var(--primary-foreground);
    pointer-events: none;
  }
  .sticky-page {
    position: fixed;
  }
  .sticky-dialog[data-placed] .sticky-page {
    right: var(--sticky-right);
    bottom: var(--sticky-bottom);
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
  /* A short window cannot hold the side-by-side card in the stage's height. */
  /* Below 601px tall the stage cannot hold the card and its close button
     (100dvh - 214px < 386px), so the card takes the whole screen. */
  @media (max-width: 760px), (max-height: 600px) {
    .end-card {
      position: fixed;
      z-index: 50;
      flex-direction: column;
      justify-content: flex-start;
      gap: 16px;
      padding: 16px 16px max(28px, env(safe-area-inset-bottom));
    }
    /* A short but wide window also lands here: keep the same 420px column as
       the sticky dialog rather than stretch the card across the screen. */
    .end-actions {
      margin-top: auto;
      width: min(420px, 100%);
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
      width: min(420px, 100%);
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
