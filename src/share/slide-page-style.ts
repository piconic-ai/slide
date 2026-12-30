import { html, raw } from 'hono/html'
import {
  BESIDE_SLIDE,
  EDGE_TO_EDGE,
  SLIDE_BY_HEIGHT,
} from '../site/poster-shape'
import { SET } from '../site/springs'
import { FADE_MS, FIRST_PICTURE, GOING, SLIDES_FIRST } from './slides-first'

/** Not a wide screen (DESIGN.md, "並べ方"). */
export const NARROW = ['(max-width: 760px)', ...EDGE_TO_EDGE].join(', ')

/**
 * The screens laid out as a phone's on which the slides and their pages come down to
 * a button floating at the lower edge of the window: a phone held sideways, and a
 * window that is low for its width. There, 200px of the page are not slides, and the
 * button takes 82px.
 */
const FULL_OF_SLIDES = [
  '(max-height: 480px)',
  // A zoomed page is as wide as 430.5px, which has to be in one of them.
  ...(
    [
      [352, 430],
      [430, 600],
      [600, 760],
    ] as const
  ).map(
    ([over, width]) =>
      `(min-width: ${over}.02px) and (max-width: ${width}px) and (max-height: ${Math.ceil((width * 9) / 16) + 282}px)`,
  ),
]

/** The others, on which there is room to read under the slides. */
export const ROOM_UNDER_SLIDES = `not (${FULL_OF_SLIDES.map((screens) => `(${screens})`).join(' or ')})`

/** How many floats stand for the reader's disc beside the words. */
export const CURVE_STEPS = 12

/** How deep each begins, and how wide the disc is there, in parts of its radius. */
const curveSteps = () =>
  Array.from({ length: CURVE_STEPS }, (_, step) => {
    const depth = step / CURVE_STEPS
    const chord = Math.sqrt(1 - depth ** 2)
    return `.slide-curve > :nth-child(${step + 1}) { --depth: ${depth.toFixed(4)}; --chord: ${chord.toFixed(4)}; }`
  }).join('\n  ')

/**
 * The page of a slide (F03-AC229 to F03-AC239, F03-AC268 to F03-AC274, F03-AC281 to F03-AC285):
 * src/share/pages.tsx has its parts in the order they are read, and here they are laid out.
 *
 * Nothing on the way to the frames of the slides, the last-page card and full
 * screen may make a stacking context or hold what is fixed: those cover the whole
 * window from where they stand. So the discs go behind everything (z-index -1),
 * and no part here has a z-index, a transform or a container above such a frame.
 * Where a phone holds the slides over the notes they do have one, for as long as
 * nothing fills the window (ON_NOTES in src/share/slide-notes-style.ts).
 *
 * `.opening` is this page before it is here, drawn over a list while a cover of
 * it moves to where the slide will be (src/site/open-slide-client.ts).
 */
export const slidePageStyle = html`<style>
  .page.viewer:has(> .slide-page) {
    position: relative;
    padding-top: 16px;
  }
  :is(main, .opening-room):has(.slide-page) {
    max-width: none;
    padding-inline: 0;
    overflow-x: clip;
  }
  /* In a window that is low for its width the slide is small, and its discs do
     not reach the sides. What stands on them then comes in with them, the logo
     too: no farther out than 1.15 of the slide's height less 200px. */
  :is(body:has(> main .slide-page), .opening) {
    --page-edge: max(var(--pad), calc(50vw - 2.04 * (100svh - 196px) + 200px));
  }
  /* The author's disc goes on under the header. */
  :is(body:has(> main .slide-page), .opening) > .site-header {
    padding-inline: var(--page-edge);
    background: none;
    color: var(--slide-author-ink);
  }
  :is(body:has(> main .slide-page), .opening)
    > .site-header
    > :is(.account, .language) {
    color: var(--foreground);
  }

  /* The slide is as wide as leaves 140px or more at each side, and room for the
     header, the row of its pages and the edge of its title in the window. */
  .slide-page {
    --beside: ${raw(BESIDE_SLIDE)};
    position: relative;
    display: grid;
    grid-template-columns:
      minmax(var(--beside), 1fr) minmax(0, calc(${raw(SLIDE_BY_HEIGHT)}))
      minmax(var(--beside), 1fr);
    grid-template-areas:
      'author slide .'
      '. pages .'
      '. words .'
      '. lists .';
  }
  .slide-page > * {
    min-width: 0;
  }
  .slide-page > .stage {
    grid-area: slide;
    position: relative;
    /* The slides end at a whole pixel. In a frame that does not, its white would
       show at the right edge. */
    width: round(up, 100%, 1px);
  }
  /*
   * Chromium sends a press straight to the frame of the slides if nothing lay
   * over the frame in the last picture it drew. That picture is old right after a
   * scroll, or once a menu has opened over the slide, and the slides would get what
   * was meant for the page. This line on their lower edge makes it ask the page
   * what is under the pointer, each time.
   */
  .slide-page > .stage::before {
    content: '';
    position: absolute;
    /* Above the frame also while it fades between two languages. */
    z-index: 1;
    inset: auto 0 0;
    height: 1px;
  }
  .slide-page > .stage > :is(iframe, .deck-cover) {
    max-height: none;
  }
  /* The ground of the slides is white, as in a window of their own: those that say nothing
     of it have black words, and at first none of them is there yet (F03-AC289). Only full
     screen has a black one. They may end between two pixels, and are drawn up to the one
     before. So is that white, or it would be a line under them, as on an iPhone 390px wide. */
  html:not(.reading-fullscreen)
    .slide-page
    > .stage
    > iframe:not(:fullscreen, [data-pseudo-fullscreen]) {
    background: linear-gradient(var(--background) 0 0) no-repeat 0 0 / 100%
      round(down, 100%, 1px);
  }
  /* The cover a list was left by, until the slides are there. */
  .opened-cover {
    position: absolute;
    inset: 0;
    aspect-ratio: auto;
  }
  /* The first page of the slides, until they are there. */
  .first-picture {
    display: none;
  }
  @media screen {
    [${FIRST_PICTURE}] .first-picture {
      position: absolute;
      inset: 0;
      display: block;
      width: 100%;
      height: 100%;
    }
    [${FIRST_PICTURE}='${GOING}'] .first-picture,
    .opened-cover.${GOING} {
      opacity: 0;
      pointer-events: none;
    }
    @media (prefers-reduced-motion: no-preference) {
      [${FIRST_PICTURE}='${GOING}'] .first-picture,
      .opened-cover.${GOING} {
        transition: opacity ${FADE_MS}ms ease-out;
      }
    }
  }
  /* Where a slide is that cannot be shown here: as large as a slide. */
  .slide-page > .stage > .source-fallback {
    box-sizing: border-box;
    aspect-ratio: 16 / 9;
    min-height: 0;
  }

  /* Each disc has its centre on a corner of the slide and its height as radius:
     9/16 of its width. */
  .slide-discs {
    grid-area: slide;
    position: relative;
    /* Just the slides, which the band of a kept version pushes down. */
    align-self: end;
    aspect-ratio: 16 / 9;
    /* It lies over the slide, and only looks. */
    pointer-events: none;
  }
  .slide-discs::before,
  .slide-discs::after,
  .opening-disc {
    content: '';
    position: absolute;
    z-index: -1;
    width: 112.5%;
    aspect-ratio: 1;
    border-radius: 50%;
  }
  .slide-discs::before,
  .opening-disc:nth-child(1) {
    left: -56.25%;
    top: -100%;
    background: var(--slide-author);
  }
  .slide-discs::after,
  .opening-disc:nth-child(2) {
    left: 43.75%;
    top: 0;
    background: var(--slide-reader);
  }

  /* The author, on their disc, and what is done with the slides, whose menus
     lie over them. In a low window a name of many lines goes on below the disc:
     that does not make the row of the slides higher, and the words take the colour
     of the disc with them. */
  .slide-page > .viewer-author {
    --behind-words: var(--slide-author);
    --face: 64px;
    --down: 50px;
    --event-lines: 3;
    grid-area: author;
    position: absolute;
    /* Its menus open over the slides, and all that lies on them. */
    z-index: 6;
    inset: var(--down) 12px auto var(--page-edge);
    display: grid;
    align-content: start;
    justify-items: start;
    gap: 12px;
    color: var(--slide-author-ink);
  }
  .slide-page > .viewer-author .author-link {
    display: grid;
    justify-items: start;
    gap: 12px;
    color: inherit;
    font: 700 var(--text-label) / 1.4 var(--font-head);
    text-decoration: none;
    overflow-wrap: anywhere;
  }
  .slide-page > .viewer-author .author-link > span:last-child {
    background: var(--behind-words);
  }
  /* Where they spoke, right under their name. What can be pressed is 44px high with
     the room before the marks. */
  .slide-page > .viewer-author > .author-event {
    box-sizing: border-box;
    min-width: 44px;
    min-height: 44px;
    padding-bottom: 6px;
    color: inherit;
    font: var(--text-note) / 1.4 var(--font-sans);
    text-decoration: none;
    overflow-wrap: anywhere;
    word-break: auto-phrase;
    line-break: strict;
  }
  .slide-page > .viewer-author > .author-link ~ .author-event {
    margin-top: -10px;
  }
  .slide-page > .viewer-author > .author-event > span:last-child {
    display: -webkit-box;
    overflow: hidden;
    background: var(--behind-words);
    -webkit-box-orient: vertical;
    -webkit-line-clamp: var(--event-lines);
    line-clamp: var(--event-lines);
  }
  /* Where the slides are lower than 360px, so are the discs, and the marks under the
     event would come out of theirs. */
  @media (max-width: 920px), (max-height: 556px) {
    .slide-page > .viewer-author:has(> .author-event) {
      --down: 20px;
      --event-lines: 2;
    }
  }
  .slide-page > .viewer-author .author-face {
    width: var(--face);
    height: var(--face);
    font-size: 28px;
  }
  /* The "+", as on the faces of the top page: on the edge of the face, with a ring
     of what is behind it. */
  .slide-page > .viewer-author > .follow-face {
    position: absolute;
    top: calc(var(--face) - 32px);
    left: calc(var(--face) - 30px);
  }
  .slide-page > .viewer-author .plus > svg {
    width: 30px;
    height: 30px;
    padding: 7px;
    outline: 3px solid var(--behind-words);
  }
  /* The event puts the marks, and so their menus, lower. */
  .slide-page > .viewer-author:has(> .author-event) {
    --event: 71px;
  }
  /* Beside slides that are not public yet, which have no menu to put it in (F03-AC282). */
  .slide-page > .viewer-author > a.viewer-edit {
    display: inline-flex;
    align-items: center;
    box-sizing: border-box;
    min-height: 44px;
    padding: 0 14px;
    border: var(--line) solid currentColor;
    border-radius: var(--radius-full);
    background: var(--behind-words);
    color: inherit;
    font: 700 var(--text-note) / 1.2 var(--font-head);
    text-decoration: none;
    white-space: nowrap;
  }
  @media (hover: hover) {
    .slide-page > .viewer-author > a.viewer-edit:hover {
      background: var(--foreground);
      color: var(--background);
    }
  }

  /* What is done with the slides: a mark and its word. */
  .slide-page .viewer-actions {
    position: relative;
    display: flex;
    margin-left: -8px;
    border-radius: var(--radius-sm);
    background: var(--behind-words);
  }
  .slide-page .viewer-actions summary {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 6px;
    box-sizing: border-box;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: 700 13px / 1 var(--font-head);
    text-decoration: none;
    cursor: pointer;
    width: 48px;
    height: 56px;
    min-height: 0;
  }
  /* Its dots stand beside the other mark, not beside its word. */
  .slide-page .viewer-actions .more-menu > summary {
    align-content: start;
    padding-top: 6px;
  }
  .slide-page .viewer-actions .more-menu > summary > span {
    width: auto;
    height: auto;
    background: none;
    font-size: 28px;
  }
  .slide-page :is(.sticky-mark, .share-mark) {
    width: 28px;
    height: 28px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* A menu opens beside the marks, over the slide. It ends in the window with
     every address that could not be copied. */
  .slide-page .viewer-actions .action-menu {
    position: static;
  }
  .slide-page .viewer-actions .menu-items {
    inset: 0 auto auto calc(100% + 6px);
    box-sizing: border-box;
    width: max-content;
    max-width: none;
    max-height: max(140px, calc(100svh - 300px - var(--event, 0px)));
    overflow-y: auto;
    overscroll-behavior: contain;
    color: var(--foreground);
  }

  /* What only the author is told, about the page as a whole (F03-AC236): a band
     that stays, in the row of the header, where it moves nothing. It keeps 16px
     from the logo and from the languages, which are 110px wide at most and 8px
     before the 104px of the account. Where its longest sentence, 570px with the
     button, has room for that on both sides alike, it is in the middle. */
  .page.viewer:has(> .slide-page) > .viewer-notice:not(.viewer-notice-quiet) {
    --before: 255px;
    --after: 238px;
    position: absolute;
    top: -30px;
    right: calc(
      var(--page-edge) +
        clamp(
          var(--after),
          100% - 2 * var(--page-edge) - var(--before) - 570px,
          var(--before)
        )
    );
    left: calc(var(--page-edge) + var(--before));
    translate: 0 -50%;
    flex-wrap: nowrap;
    gap: 16px;
    box-sizing: border-box;
    width: fit-content;
    min-height: 54px;
    margin: 0 auto;
    padding: 5px 5px 5px 22px;
    border: 0;
    border-radius: var(--radius-full);
    background: var(--foreground);
    color: var(--background);
    font: 700 var(--text-note) / 1.4 var(--font-head);
  }
  /* Beside it a globe has to do on a screen that is not that wide, and on one
     that is hardly wide the mark of the logo. */
  @media (max-width: 1099px) {
    .page.viewer:has(> .slide-page) > .viewer-notice:not(.viewer-notice-quiet) {
      --after: 172px;
    }
    body:has(.slide-page):has(
        .viewer > .viewer-notice:not(.viewer-notice-quiet)
      )
      > .site-header
      .language
      summary
      span {
      display: none;
    }
  }
  @media (min-width: 761px) and (max-width: 860px) and (orientation: landscape) {
    .page.viewer:has(> .slide-page) > .viewer-notice:not(.viewer-notice-quiet) {
      --before: 60px;
    }
    body:has(.slide-page):has(
        .viewer > .viewer-notice:not(.viewer-notice-quiet)
      )
      > .site-header
      .brand {
      width: 44px;
      overflow: hidden;
    }
    body:has(.slide-page):has(
        .viewer > .viewer-notice:not(.viewer-notice-quiet)
      )
      > .site-header
      .logo {
      flex: none;
      max-width: none;
    }
  }
  /* Why the author's own version does not show: over the slides that are not
     there, so it may push them down. */
  .page.viewer:has(> .slide-page) > .viewer-notice-quiet {
    margin: 0 var(--page-edge) 16px;
    background: var(--background);
  }
  .page.viewer:has(> .slide-page) > .viewer-notice p {
    margin: 0;
    text-wrap: balance;
    word-break: auto-phrase;
  }
  .page.viewer:has(> .slide-page) > .viewer-notice button {
    min-height: 44px;
    padding: 0 18px;
    border: 0;
    background: var(--background);
    color: var(--foreground);
    font-size: var(--text-note);
    white-space: nowrap;
  }
  /* To publish is one of the few things in yellow (DESIGN.md). */
  .page.viewer:has(> .slide-page) > [data-author-band] button {
    background: var(--on);
  }

  /* The row of pages, as wide as the slide. It goes on over the reader's disc, so
     on a dark one it brings its own ground. */
  .slide-page > .viewer-nav {
    position: relative;
    grid-area: pages;
    display: flex;
    align-items: center;
    margin-top: 4px;
    border-radius: var(--radius-full);
    background: var(--slide-reader-ground);
  }
  .slide-page > .viewer-nav > .viewer-page-controls {
    flex: 1;
    min-width: 0;
  }
  .viewer-screens {
    display: flex;
    flex: none;
  }

  /* The note of the reader: a round button on the lower right of the window, which
     is on their disc, wherever the slides are (F48-AC150). Under the menus, and over
     the keyboard while one writes (makeRoomForKeys). */
  .slide-page > .viewer-note {
    --floor: max(env(safe-area-inset-bottom), var(--covered, 0px));
    position: fixed;
    right: calc(28px + env(safe-area-inset-right));
    bottom: calc(26px + var(--floor));
    z-index: 2;
  }
  .slide-page:not([data-writing]) > .viewer-note[data-away],
  html:is(.reading-open, .reading-fullscreen) .viewer-note,
  .slide-page:has(> .stage > iframe[data-pseudo-fullscreen]) > .viewer-note {
    visibility: hidden;
  }
  /* What becomes of a sheet is told wherever one has read on to. */
  .slide-page > .viewer-note[data-away] [role='status'] {
    visibility: visible;
  }
  .viewer-note .sticky-trigger {
    position: relative;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: 72px;
    height: 72px;
    min-height: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-full);
    background: var(--primary);
    color: var(--primary-foreground);
    text-decoration: none;
    cursor: pointer;
  }
  .viewer-note .sticky-trigger > svg {
    width: 34px;
    height: 34px;
  }
  @media (hover: hover) {
    .viewer-note .sticky-trigger:hover {
      background: var(--primary-hover);
    }
  }

  /*
   * The words run along the reader's disc and never over it. They begin below the
   * row of pages, so the disc's centre is that much above them, at the slide's
   * right edge.
   */
  .slide-words {
    --slide: 100cqi;
    --edge: 0px;
    --below: 66px;
    --clear: 30px;
    grid-area: words;
    container-type: inline-size;
    margin-top: 14px;
  }
  /* A slide on another site turns its own pages: the words begin under it. */
  .slide-page:not(:has(> .viewer-nav)) > .slide-words {
    --below: 14px;
  }
  /*
   * The disc, for the words, is a stack of floats: each is as wide as the disc
   * is at its top. Lines follow the circle itself. What cannot be cut to a
   * circle (an image, a table) gets the width that is free
   * beside it, and goes further down when that is under 240px.
   */
  .slide-curve {
    height: var(--below);
    margin-top: calc(-1 * var(--below));
    pointer-events: none;
  }
  .slide-curve > i {
    --radius: calc(var(--slide) * 9 / 16 + var(--clear));
    float: right;
    clear: right;
    width: calc(var(--radius) * var(--chord) - var(--edge));
    height: calc(var(--radius) / ${raw(String(CURVE_STEPS))});
    shape-outside: circle(
      var(--radius) at calc(100% + var(--edge))
        calc(-1 * var(--radius) * var(--depth))
    );
  }
  ${raw(curveSteps())} .slide-words > :not(.slide-curve) {
    max-width: 720px;
  }
  .slide-words :is(pre, table, hr) {
    min-width: min(100%, 240px);
  }
  /*
   * A page of slides lies over the disc, as the slide above does, always as wide
   * as the column. For the floats it has no width, or it would be cut to the
   * room beside them. Its caption keeps to that room.
   */
  .slide-words .article-embed {
    --column: min(100cqi, 720px);
    display: flow-root;
    width: 0;
    max-width: none;
  }
  .slide-words .article-embed > * {
    width: var(--column);
  }
  .slide-words .article-embed > .article-embed-caption {
    max-width: 40cqi;
  }
  .slide-words .article-text {
    max-width: none;
  }

  .slide-lists {
    grid-area: lists;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: clamp(44px, 5vw, 76px);
  }
  .slide-lists:has(> :is([data-reader-lists]:not(:empty), .viewer-talks)) {
    margin-top: clamp(44px, 5vw, 76px);
  }
  .slide-lists :is(.citations h2, .viewer-talks-head) {
    margin-top: 0;
  }
  /* Where they are read from takes no row of its own. */
  .slide-lists > .viewer-lists-anchor {
    position: absolute;
  }

  @media (max-width: 999px) {
    .page.viewer:has(> .slide-page) > .viewer-notice:not(.viewer-notice-quiet) {
      gap: 12px;
      font-size: 13px;
      line-height: 1.35;
    }
    .page.viewer:has(> .slide-page) > .viewer-notice button {
      padding: 0 14px;
      font-size: 13px;
    }
  }
  @media ${raw(NARROW)} {
    :is(body:has(> main .slide-page), .opening) {
      --page-edge: var(--pad);
    }
    .slide-page {
      grid-template-columns: minmax(0, 1fr);
      /* The author's row, also where nobody is named: every slide stands at the
         same height, to which its cover moves from a list. */
      grid-template-rows: minmax(72px, auto);
      grid-template-areas: 'author' 'slide' 'pages' 'words' 'lists';
      padding-inline: var(--pad);
    }
    .slide-page > :is(.slide-discs, .stage) {
      width: auto;
      margin-inline: calc(-1 * var(--pad));
    }
    /*
     * The slides stand in the middle of what is seen, away from the header and with
     * their author (F03-AC281). The author's disc reaches the upper edge all the same:
     * there is no more over the slides than they are high. So the page has the shape
     * of the logo. In a window too low for that they follow the header (148px).
     *
     * That room is a row of its own, and what only the author is told stands in it. It
     * ends at a whole pixel, as the slides are drawn from one.
     */
    :is(main, .opening-room):has(.slide-page) {
      /* The name beside the logo stands on the disc too. */
      --highest: 45vw;
      --over-author: max(
        0px,
        round(down, min(var(--highest), 50svh - 28.125vw) - 148px, 1px)
      );
    }
    /* Where the logo is its mark alone. */
    @media (max-width: 760px) {
      :is(main, .opening-room):has(.slide-page) {
        --highest: 56.25vw;
      }
    }
    .page.viewer:has(> .slide-page) {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      align-content: start;
      padding-top: 8px;
    }
    .page.viewer:has(> .slide-page)::before {
      content: '';
      grid-area: 1 / 1;
      height: var(--over-author);
    }
    /* What is said over the slides may push them down, and their disc from under the
       logo, which on a dark one would be white on white. */
    body:has(
        .page.viewer > .viewer-notice:not([hidden]) ~ .slide-page,
        .stage > [data-stored-band] > *
      )
      > .site-header {
      background: var(--slide-author-ground);
      color: var(--foreground);
    }
    .page.viewer:has(> .slide-page) > .viewer-notice:not(.viewer-notice-quiet) {
      grid-area: 1 / 1;
      align-self: start;
      position: static;
      translate: none;
      justify-content: space-between;
      font-size: var(--text-note);
      width: auto;
      margin: 0 var(--pad) 12px;
      border-radius: 30px;
    }
    .slide-page > .viewer-author {
      --behind-words: none;
      --face: 52px;
      --beside-face: 12px;
      position: relative;
      inset: auto;
      /* One row: the name, with the event under it, and then the marks. */
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-auto-columns: auto;
      grid-auto-flow: column;
      align-items: center;
      justify-items: stretch;
      margin: 0 0 20px;
      border-radius: var(--radius-full);
      /* On a dark disc the row brings its own ground: what is written there goes on
         past the disc. */
      background: var(--slide-author-ground);
      color: var(--foreground);
    }
    .slide-page > .viewer-author .author-link {
      grid-area: 1 / 1;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: var(--beside-face);
    }
    .slide-page > .viewer-author > .author-event {
      grid-area: 1 / 1;
      align-self: end;
      justify-self: start;
      /* It can be pressed down to the slides. */
      margin: 0 0 -20px;
      padding-bottom: 23px;
    }
    .slide-page > .viewer-author > .author-link ~ .author-event {
      max-width: calc(100% - var(--face) - var(--beside-face));
      margin: 0 0 -20px calc(var(--face) + var(--beside-face));
    }
    .slide-page > .viewer-author > .author-event > span:last-child {
      -webkit-line-clamp: 1;
      line-clamp: 1;
      background: none;
      word-break: break-all;
    }
    .slide-page > .viewer-author .author-face {
      font-size: 24px;
    }
    /* No name is taller than the face, or it would push the slides down. */
    .slide-page > .viewer-author .author-link > span:last-child {
      display: -webkit-box;
      overflow: hidden;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      line-clamp: 2;
    }
    /* Beside the upper half of the face, over the event. */
    .slide-page
      > .viewer-author:has(> .author-event)
      .author-link
      > span:last-child {
      align-self: start;
      margin-top: 3px;
      -webkit-line-clamp: 1;
      line-clamp: 1;
      word-break: break-all;
    }
    .slide-page > .viewer-author .plus > svg {
      outline-color: var(--slide-author);
    }
    /* A short name keeps to one line, so that the slides stand where their cover
       from a list has come to (F53-AC4). */
    @media (max-width: 374px) {
      .slide-page > .viewer-author {
        --beside-face: 8px;
        gap: 6px;
      }
    }
    /* At the end of the author's row. Their words are read out alone. */
    .slide-page .viewer-actions {
      flex: none;
      margin: 0 -10px 0 -4px;
    }
    .slide-page .viewer-actions summary {
      width: 44px;
      height: 44px;
    }
    .slide-page .viewer-actions .more-menu > summary {
      align-content: center;
      padding-top: 0;
    }
    .slide-page .viewer-actions .share-trigger > span {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    /* It hangs from the row, over the slide, and never past the screen. */
    .slide-page .viewer-actions .menu-items {
      inset: calc(100% + 4px) 10px auto auto;
      max-width: calc(100vw - 2 * var(--pad));
      max-height: none;
    }
    .slide-page > .viewer-note {
      right: calc(16px + env(safe-area-inset-right));
      bottom: calc(16px + var(--floor));
    }
    .viewer-note .sticky-trigger {
      width: 66px;
      height: 66px;
    }
    /* On a page no longer than the window, its last links end before the button. */
    body:has(> main .viewer-note) > .site-footer {
      padding-right: calc(94px + env(safe-area-inset-right));
    }
    /* It stands below them, on the disc that the words go around. */
    @media ${raw(FULL_OF_SLIDES.join(', '))} {
      .slide-page > .viewer-note {
        position: relative;
        inset: auto;
        grid-area: words;
        align-self: start;
        justify-self: end;
        margin-top: 8px;
      }
      /* Beside it, not under it. */
      .slide-page .translation-words {
        right: 76px;
      }
    }
    .slide-words {
      --slide: calc(100cqi + 2 * var(--pad));
      --edge: var(--pad);
      --clear: 12px;
    }
    /* On most phones there is room beside the disc for seven letters of this size,
       and so for most phrases: a larger title is cut within them. */
    .slide-words .viewer-title h1 {
      font-size: 21px;
      line-height: 1.4;
    }
    /* Higher up, where the disc is widest. */
    .slide-page:not(:has(> .viewer-nav)) > .slide-words {
      --clear: 8px;
    }
    /* The words go along the disc here, so a page of slides stands below it. */
    .slide-words .article-embed {
      width: 100%;
    }
    .slide-words .article-embed > .article-embed-caption {
      max-width: none;
    }
    /*
     * The slides have the window to themselves until one reads on (F03-AC285): what is
     * under the title comes then, a little from below. The footer does not move, or the
     * page would be longer for it.
     */
    @media screen {
      /* However little there is on it, one can read on: the page goes a little past the
         window, also past one without the bars of its browser. */
      body:has(.slide-page) {
        min-height: calc(100lvh + 16px);
      }
      [${SLIDES_FIRST}]
        :is(.notes-tabs, .slide-about, .slide-lists, .site-footer) {
        opacity: 0;
        /* A finger or a mouse goes past them. Who hears the page still presses them. */
        pointer-events: none;
      }
      [${SLIDES_FIRST}] :is(.notes-tabs, .slide-about, .slide-lists) {
        translate: 0 14px;
      }
      @media (prefers-reduced-motion: no-preference) {
        :is(.notes-tabs, .slide-about, .slide-lists, .site-footer) {
          transition: ${SET.duration}ms ${raw(SET.easing)};
          transition-property: opacity, translate;
        }
      }
    }
  }
</style>`
