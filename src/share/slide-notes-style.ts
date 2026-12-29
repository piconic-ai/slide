import { html, raw } from 'hono/html'
import { SLIDE_BY_HEIGHT } from '../site/poster-shape'
import { NARROW, ROOM_UNDER_SLIDES } from './slide-page-style'

/**
 * The page of slides whose notes are read on a tab, under slides that are held. Not under
 * the band of a kept version, whose height is not known here.
 */
const HOLDING =
  '.slide-page[data-notes-tab]:not(:has(> .stage > [data-stored-band] > *))'
/**
 * The same while neither the slides nor their pages fill the window: no part above them
 * may keep them from it (slidePageStyle).
 */
const ON_NOTES = `html:not(.reading-open, .reading-fullscreen) ${HOLDING}:not(:has(> .stage > [data-pseudo-fullscreen]))`

/**
 * The notes of a reader on the page of a slide. On a wide screen the slides make room
 * for them on the right, where they stand on the reader's disc (F48-AC112). Else two tabs
 * under the title change between the words of the slides and the notes. The disc stays
 * where it is, and the sheets take its colour (F48-AC153, F48-AC160). The slides stay in
 * sight as one reads on down the notes (F48-AC162).
 */
export const slideNotesStyle = html`<style>
  /* A note is a white sheet. The corner of the one that is written on is folded, as on
     its sign, and lies flat once it is stuck (F48-AC107, F48-AC160). */
  .paper {
    position: relative;
    background: var(--background);
    color: var(--foreground);
  }
  .note-sheet {
    --fold: 24px;
    isolation: isolate;
    background: none;
  }
  .note-sheet::before,
  .note-sheet::after {
    content: '';
    position: absolute;
    z-index: -1;
  }
  .note-sheet::before {
    inset: 0;
    background: var(--background);
    clip-path: polygon(
      0 0,
      100% 0,
      100% calc(100% - var(--fold)),
      calc(100% - var(--fold)) 100%,
      0 100%
    );
  }
  .note-sheet::after {
    right: 0;
    bottom: 0;
    width: var(--fold);
    height: var(--fold);
    background: linear-gradient(
      135deg,
      rgb(0 0 0 / 20%) calc(50% - 0.5px),
      transparent 50%
    );
  }
  @media (forced-colors: active) {
    .paper {
      border: 1px solid CanvasText;
    }
  }
  /* One writes on all of it. The caret shows the focus. */
  .paper > textarea,
  .paper > textarea:focus {
    box-sizing: border-box;
    width: 100%;
    max-width: none;
    height: 100%;
    min-height: 0;
    padding: 15px 18px 0;
    border: 0;
    border-radius: 0;
    outline: none;
    background: none;
    color: inherit;
    font: 700 18px / 1.55 var(--font-head);
    resize: none;
  }
  /* What is said of the memo, under it and beside the corner. */
  .paper-row {
    display: flex;
    gap: 10px;
    margin: 0;
    padding: 0 30px 9px 18px;
    color: var(--muted-foreground);
    font: 700 13px / 1.4 var(--font-head);
  }
  .paper-row > :empty {
    display: none;
  }
  .paper-row > :not([role='alert']) {
    flex: none;
  }
  .paper-row > [role='alert'] {
    color: var(--destructive);
  }
  .paper-row > :last-child {
    margin-left: auto;
  }

  .papers {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .papers[hidden],
  .papers[data-away],
  .slide-page:not([data-notes]) .papers,
  .notes-ground,
  .notes-tabs {
    display: none;
  }
  .papers > .paper {
    padding: 13px 42px 14px 18px;
    font: 700 var(--text-label) / 1.6 var(--font-head);
    overflow-wrap: anywhere;
    word-break: auto-phrase;
    line-break: strict;
  }
  .papers p {
    margin: 0;
    white-space: pre-wrap;
  }
  /* Its menu, at the upper right. The words keep off it also where it is not there,
     so they do not move as the page turns. */
  .papers .button-icon {
    position: absolute;
    top: 5px;
    right: 0;
  }
  .papers .button-icon[hidden] {
    display: none;
  }
  .papers .button-icon > span {
    background: none;
    font-size: 20px;
  }
  /* The whole sheet leads to its page. */
  .papers a {
    position: absolute;
    inset: 0;
  }
  .papers a[hidden] {
    display: none;
  }
  .papers a:focus-visible {
    outline-offset: -4px;
  }
  .papers > .paper:not([data-here]) {
    background: color-mix(in srgb, var(--background) 42%, var(--slide-reader));
  }
  @media (hover: hover) {
    .papers > .paper:not([data-here]):hover {
      background: color-mix(
        in srgb,
        var(--background) 66%,
        var(--slide-reader)
      );
    }
  }

  .slide-page[data-notes] {
    --notes: clamp(220px, 26.6vw, 340px);
    grid-template-columns:
      minmax(140px, 1fr) minmax(0, calc(${raw(SLIDE_BY_HEIGHT)}))
      minmax(var(--notes), 1fr);
  }
  .slide-words {
    position: relative;
  }
  /*
   * Beside the slides, from where the disc is wide enough for them down to where it is
   * no more, or to the button of the note. The disc has its centre on the corner of
   * the slides. How far from there its edge is above their right side would be a root
   * of squares of lengths, which CSS has only by way of angles.
   */
  .papers {
    --disc: 56.25cqi;
    --gap: clamp(18px, 2vw, 26px);
    --wide: min(262px, var(--notes) - 2.2 * var(--gap), 0.7 * var(--disc));
    --out: tan(atan2(var(--gap) + var(--wide), var(--disc)));
    --from: calc(var(--disc) * (1 - sin(acos(min(0.95, var(--out))))));
    position: absolute;
    top: calc(var(--from) - var(--disc) - var(--below));
    left: calc(100% + var(--gap));
    box-sizing: border-box;
    width: var(--wide);
    max-height: min(
      2 * (var(--disc) - var(--from)),
      100svh - 196px - var(--from)
    );
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }

  /* The sheet that one writes on, over the button that sticks it, in line with the
     notes (F48-AC107). They give way to it. */
  .slide-page[data-writing] .papers {
    max-height: max(0px, 100svh - 360px - var(--from) - var(--covered, 0px));
  }
  .note-sheet {
    --gap: clamp(18px, 2vw, 26px);
    --wide: min(262px, var(--notes) - 2.2 * var(--gap));
    position: fixed;
    right: calc(var(--notes) - var(--gap) - var(--wide));
    bottom: calc(112px + var(--floor));
    display: grid;
    grid-template-rows: minmax(0, 1fr) auto;
    width: var(--wide);
    height: 150px;
    transform-origin: 100% 100%;
    animation: note-sheet 0.16s ease-out;
  }
  .note-sheet[hidden] {
    display: none;
  }
  @keyframes note-sheet {
    from {
      opacity: 0;
      transform: translateY(14px) scale(0.94);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .note-sheet {
      animation: none;
    }
  }
  .note-sheet > textarea,
  .note-sheet > textarea:focus {
    padding-right: 44px;
  }
  .note-sheet > .note-sheet-close {
    position: absolute;
    top: 2px;
    right: 0;
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
  }
  .note-sheet-close > svg,
  .sticky-trigger > :is(.stick-mark, .keep-mark) {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* What went wrong takes the place of the page. */
  .note-sheet > .paper-row:has(> [role='alert']:not(:empty)) > :first-child {
    display: none;
  }
  /* What the button does now: bring a sheet out, stick it, or keep what it says. */
  .sticky-trigger:not([data-sheet='new']) > .stick-mark,
  .sticky-trigger:not([data-sheet='edit']) > .keep-mark,
  .sticky-trigger:is([data-sheet='new'], [data-sheet='edit']) > .sticky-mark {
    display: none;
  }
  .viewer-note .sticky-trigger:disabled {
    background: var(--primary);
    color: rgb(255 255 255 / 45%);
    cursor: default;
  }
  .sticky-trigger:disabled > .tooltip {
    display: none;
  }
  /* What was given up on the sheet stands over what was deleted, where both can be
     had back. */
  .viewer .note-undo-toast.of-draft {
    bottom: calc(80px + var(--floor));
  }
  .viewer:has(.note-undo-toast:not(.of-draft, [hidden])) .of-draft {
    bottom: calc(136px + var(--floor));
  }
  @media (max-width: 400px) {
    /* The bar under it needs a second line for two things at once. */
    .viewer:has(
        .note-undo-toast:not(.of-draft)
          > span:not([hidden])
          ~ span:not([hidden])
      )
      .of-draft {
      bottom: calc(158px + var(--floor));
    }
  }
  /* Tells the script where the lower edge is that fixed parts stand on. */
  .note-floor {
    position: fixed;
    bottom: 0;
    left: 0;
    width: 1px;
    height: 0;
  }

  @media ${raw(NARROW)} {
    .slide-page[data-notes] {
      grid-template-columns: minmax(0, 1fr);
    }
    /* What belongs to the one of the two that is chosen. On paper the words are there
       in any case, after the notes. */
    .papers {
      display: none;
    }
    .slide-page[data-notes-tab] .papers:not([hidden]) {
      display: flow-root;
    }
    @media screen {
      .notes-tabs:not([hidden]) {
        display: block;
        margin-top: 12px;
      }
      /* The notes alone are under the tabs, down to the end of the page. */
      .slide-page[data-notes-tab] :is(.slide-about, .slide-lists),
      main:has(.slide-page[data-notes-tab]) + .site-footer {
        display: none;
      }
      main:has(.slide-page[data-notes-tab]) {
        padding-bottom: 0;
      }
      /* The words may be fewer than the notes were. With the header and the footer this
         is long enough for the slides to stay where they were held (showNotes). */
      main:has(.slide-page[data-at-edge]) {
        min-height: calc(100lvh + var(--over-author));
      }
      /* For a moment, and on an iPhone alone (behind-the-clock-client.ts). */
      @supports (-webkit-touch-callout: none) {
        .notes-ground:not([hidden]) {
          display: block;
          position: fixed;
          z-index: 1;
          inset: 0 0 auto;
          height: 12px;
          background-color: var(--background);
          opacity: 0.1;
          pointer-events: none;
        }
      }
    }
    /* Beside the button of the note, which floats over the lower edge. The curve that
       breaks the title is still there, and would push them down: for it they have no
       width. */
    .papers,
    .slide-page[data-writing] .papers {
      --beside: min(100cqi - 68px, 420px);
      position: static;
      width: 0;
      max-height: none;
      margin-block: 14px calc(24px + env(safe-area-inset-bottom));
      overflow: visible;
    }
    @media screen {
      /* On the white of the page the sheets have the colour of the disc. That white
         goes on around each of them, or the upper ones would run into the disc. On
         paper they are as beside the slides. */
      .papers > .paper {
        box-shadow: 0 0 0 5px var(--background);
      }
      .papers > .paper[data-here] {
        background: var(--slide-reader);
        color: var(--slide-reader-ink);
      }
      .papers > .paper[data-here] .button-icon {
        color: inherit;
      }
      .papers > .paper[data-here] .marker[data-marked] {
        background: var(--background);
        color: var(--foreground);
      }
      .papers > .paper:not([data-here]) {
        background: color-mix(
          in srgb,
          var(--slide-reader) 36%,
          var(--background)
        );
      }
      @media (hover: hover) {
        .papers > .paper:not([data-here]):hover {
          background: color-mix(
            in srgb,
            var(--slide-reader) 56%,
            var(--background)
          );
        }
      }
      /*
       * The slides, the row of their pages and the discs are held at the upper edge of
       * the window as the page is moved. In the grid each has all rows from its own
       * on to move over, which then have their heights from elsewhere.
       */
      @media ${raw(ROOM_UNDER_SLIDES)} {
        /* For the script that moves the page (held-slides-client.ts). */
        ${raw(HOLDING)} {
          --held: 1;
        }
        ${raw(ON_NOTES)} {
          /* A little more where a bar for scrolling takes its place in the window. */
          --slides: calc(100vw * 9 / 16);
          --pages: 52px;
          grid-template-rows: minmax(72px, auto) auto var(--pages);
        }
        ${raw(ON_NOTES)}:not(:has(> .viewer-nav)) {
          --pages: 0px;
        }
        ${raw(ON_NOTES)}::before {
          content: '';
          grid-area: slide;
          align-self: start;
          aspect-ratio: 16 / 9;
          margin-inline: calc(-1 * var(--pad));
        }
        ${raw(ON_NOTES)} > :is(.slide-discs, .stage, .viewer-nav) {
          position: sticky;
          top: 0;
          grid-row-end: lists;
          align-self: start;
          /* Under the sheet that one writes on, and its button. */
          z-index: 2;
        }
        ${raw(ON_NOTES)} > .slide-discs {
          z-index: -1;
        }
        ${raw(ON_NOTES)} > .viewer-nav {
          top: calc(var(--slides) + 4px);
        }
        /* Slides that are not there yet let what goes by under them show through. Safari
           paints the room behind the clock with the only background colour of what is at
           the upper edge, or else with what it sees there: the slide. So this is none, as
           the black of the frame is none. */
        ${raw(ON_NOTES)} > .stage {
          background: linear-gradient(var(--background) 0 0);
        }
        /* Colours that the reader chose leave a gradient out. */
        @media (forced-colors: active) {
          ${raw(ON_NOTES)} > .stage {
            background: Canvas;
          }
        }
        /* What goes by is not seen through the row of pages, but the disc is. */
        ${raw(ON_NOTES)} > .stage::after {
          content: '';
          position: absolute;
          top: 100%;
          inset-inline: 0;
          height: calc(var(--slides) + var(--pages) - 100%);
          background: radial-gradient(
            circle farthest-side at 100% 0,
            var(--slide-reader) calc(56.25% - 0.5px),
            var(--background) calc(56.25% + 0.5px)
          );
        }
        /* The white over the note that goes under that row. */
        ${raw(ON_NOTES)} .papers::before {
          content: '';
          position: sticky;
          top: calc(var(--slides) + var(--pages) + 5px);
          z-index: 1;
          display: block;
          width: calc(var(--beside) + 10px);
          height: 5px;
          margin: 0 0 -5px -5px;
          background: var(--background);
          translate: 0 -5px;
        }
        /* What the keyboard goes to is not left under them. */
        ${raw(ON_NOTES)} .slide-head :is(a, button) {
          scroll-margin-top: calc(var(--slides) + var(--pages) + 12px);
        }
      }
    }
    /* The tab does it. */
    .notes-away,
    .more-menu:has(.notes-away:only-child) {
      display: none;
    }
    .papers > .paper {
      box-sizing: border-box;
      width: var(--beside);
      padding: 10px 42px 11px 14px;
      font-size: 16px;
    }
    .papers > .paper + .paper {
      margin-top: 8px;
    }
    .papers .button-icon {
      top: 1px;
    }
    /* The sheet and its button stand beside each other, over the keyboard, on a strip
       of the colour of the disc, which goes on under the bars that Safari lays over
       the page. The slides are at the upper edge: there has to be a page to move them
       over. */
    .sticky-control {
      --sheet: 82px;
    }
    /* Another sheet is out where there is something to have back of the last one. */
    .slide-page[data-writing] .of-draft {
      bottom: calc(34px + var(--sheet) + var(--floor));
    }
    /* Two lines of the memo, and the row under them. */
    .sticky-control:has(.paper-row > :not(:empty)) {
      --sheet: 92px;
    }
    .slide-page[data-writing] .sticky-control::before {
      content: '';
      position: fixed;
      inset: auto 0 -200px;
      z-index: -1;
      height: calc(222px + var(--sheet) + var(--floor));
      background: var(--slide-reader);
      /* Apart from the disc, as the notes are. */
      box-shadow: 0 -5px var(--background);
    }
    .slide-page[data-writing] > .viewer-note {
      position: fixed;
      inset: auto calc(12px + env(safe-area-inset-right))
        calc(21px + var(--floor)) auto;
      margin: 0;
    }
    .slide-page[data-writing] .sticky-trigger {
      width: 62px;
      height: 62px;
    }
    /* The sheet is where it would be. */
    .slide-page[data-writing] .sticky-trigger > .tooltip {
      display: none;
    }
    .note-sheet {
      --fold: 20px;
      right: calc(84px + env(safe-area-inset-right));
      bottom: calc(11px + var(--floor));
      width: min(100vw - 96px, 420px);
      height: var(--sheet);
    }
    .note-sheet > textarea,
    .note-sheet > textarea:focus {
      padding: 12px 42px 0 16px;
    }
    .note-sheet > .paper-row {
      padding: 0 28px 6px 16px;
    }
    body:has(.slide-page[data-writing]) > main {
      min-height: 200svh;
    }
  }
</style>`
