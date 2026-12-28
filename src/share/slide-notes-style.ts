import { html, raw } from 'hono/html'
import { SLIDE_BY_HEIGHT } from '../site/poster-shape'
import { NARROW } from './slide-page-style'

/**
 * The notes of a reader on the page of a slide. On a wide screen the slides make room
 * for them on the right, where they stand on the reader's disc (F48-AC112). Else two tabs
 * under the title change between the words of the slides and the notes, and with the
 * notes the disc becomes a ground of its colour, from the slides down (F48-AC153,
 * F48-AC154).
 */
export const slideNotesStyle = html`<style>
  /* A note is a white sheet. The corner of the one that is written on is folded, as on
     its sign, and lies flat once it is stuck (F48-AC107, F48-AC147). */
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
      display: grid;
    }
    @media screen {
      .notes-tabs:not([hidden]) {
        display: block;
        margin-top: 12px;
      }
      .slide-page[data-notes-tab] :is(.slide-about, .slide-lists) {
        display: none;
      }
    }
    /* With the notes, and while one writes, there is a ground over the disc: the row
       of pages, the title and the notes. It goes down to the lower edge of the window
       that has the slides at its upper one. */
    .slide-page:is([data-notes-tab], [data-writing]) > .viewer-nav {
      --foreground: var(--slide-reader-ink);
      --muted-foreground: color-mix(
        in srgb,
        var(--slide-reader-ink) 65%,
        var(--slide-reader)
      );
      margin: 0 calc(-1 * var(--pad));
      padding: 4px var(--pad) 14px;
      border-radius: 0;
      background: var(--slide-reader);
      color: var(--slide-reader-ink);
    }
    .slide-page:is([data-notes-tab], [data-writing]) > .slide-words {
      margin-top: 0;
    }
    .slide-page:is([data-notes-tab], [data-writing]):not(:has(> .viewer-nav))
      > .slide-words {
      --below: 0px;
    }
    .slide-page:is([data-notes-tab], [data-writing])
      > .slide-words
      > .slide-head {
      --muted-foreground: color-mix(
        in srgb,
        var(--slide-reader-ink) 65%,
        var(--slide-reader)
      );
      box-sizing: border-box;
      max-width: none;
      margin: 0 calc(-1 * var(--pad));
      /* The line of a translation begins over it, and would pull it up as well. */
      padding: 0.1px var(--pad) 24px;
      background: var(--slide-reader);
      color: var(--slide-reader-ink);
    }
    .slide-page:is([data-notes-tab], [data-writing]):not(:has(> .viewer-nav))
      > .slide-words
      > .slide-head {
      padding-top: 14px;
    }
    /* It is broken as it is over the words. */
    .slide-page .viewer-title {
      max-width: 720px;
    }
    /* Beside the button of the note, which floats over the lower edge. The curve that
       breaks the title is still there, and would push them down: for it they have no
       width. */
    .papers,
    .slide-page[data-writing] .papers {
      --beside: min(100cqi - 68px, 420px);
      position: static;
      grid-template-columns: var(--beside);
      width: 0;
      max-height: none;
      margin-top: 14px;
      overflow: visible;
      gap: 8px;
    }
    @media screen {
      .slide-page:is([data-notes-tab], [data-writing])
        > .slide-words
        > .slide-head {
        min-height: calc(100lvh - var(--slide) * 9 / 16 - var(--below));
      }
      /* Safari shows more of the page than that, behind its bar. */
      .slide-page[data-notes-tab] > .slide-words > .slide-head {
        box-shadow: 0 100px var(--slide-reader);
      }
      /* They are moved in the height that is left under the title, so the slides stay
         in sight, and from their end on the page is (notes-tab-client.ts). */
      .slide-page[data-notes-tab='scroll'] .papers {
        position: absolute;
        top: auto;
        left: auto;
        width: var(--beside);
        max-height: calc(100svh - var(--above-notes));
        padding-bottom: calc(20px + env(safe-area-inset-bottom));
        overflow-y: auto;
        overscroll-behavior: auto;
      }
    }
    /* The tab does it. */
    .notes-away,
    .more-menu:has(.notes-away:only-child) {
      display: none;
    }
    .papers > .paper {
      padding: 10px 42px 11px 14px;
      font-size: 16px;
    }
    .papers .button-icon {
      top: 1px;
    }
    /* The sheet and its button stand beside each other, over the keyboard, and the
       slides at the upper edge: there has to be a page to move them over. What they
       stand on is of the colour of the disc, whatever is written there, and goes on
       under the bars that Safari lays over the page. */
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
