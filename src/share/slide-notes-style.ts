import { html, raw } from 'hono/html'
import { SLIDE_BY_HEIGHT } from '../site/poster-shape'
import { NARROW } from './slide-page-style'

/**
 * The notes of a reader on the page of a slide (F48-AC112 to F48-AC115). On a wide
 * screen the slides make room for them on the right, where they stand on the reader's
 * disc. Else they stand under the title, and the disc becomes a ground of its colour
 * from the slides down to them.
 */
export const slideNotesStyle = html`<style>
  /* A white sheet with its lower right corner folded, as on the sign of a note. */
  .paper {
    --fold: 18px;
    position: relative;
    isolation: isolate;
    background: none;
    color: var(--foreground);
  }
  .paper::before,
  .paper::after {
    content: '';
    position: absolute;
    z-index: -1;
  }
  .paper::before {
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
  .paper::after {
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

  .papers {
    display: grid;
    gap: 10px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .papers[hidden] {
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
  .papers [role='status'] {
    font-size: var(--text-note);
  }
  .papers [role='status']:empty {
    display: none;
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
  .papers > .paper:not([data-here])::before {
    background: color-mix(in srgb, var(--background) 42%, var(--slide-reader));
  }
  @media (hover: hover) {
    .papers > .paper:not([data-here]):hover::before {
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

  /* The card of the last page stands within the slides from here on
     (src/share/viewer-style.ts). Beside notes they are lower than the card where the
     window is not much wider, so its memo gives way. */
  @media (min-width: 961px) and (min-height: 601px) {
    .slide-page[data-notes] .end-card textarea {
      min-height: min(10em, 41.3vw - 291px);
    }
  }

  @media ${raw(NARROW)} {
    .slide-page[data-notes] {
      grid-template-columns: minmax(0, 1fr);
    }
    /* A ground over the disc: the row of pages, the title and the notes. It is as
       high as the disc on a phone, or as one short note needs, so what is written
       further down stays where it is on a page without notes. On a larger screen the
       disc goes on below it, and all words go around that as they always do. */
    .slide-page[data-notes] > .viewer-nav {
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
    .slide-page[data-notes] > .slide-words {
      --ground: min(var(--slide) * 9 / 16 + var(--clear), 260px);
      margin-top: 0;
    }
    .slide-page[data-notes]:not(:has(> .viewer-nav)) > .slide-words {
      --below: 0px;
    }
    .slide-page[data-notes] > .slide-words > .slide-head {
      box-sizing: border-box;
      max-width: none;
      min-height: calc(var(--ground) - var(--below));
      margin: 0 calc(-1 * var(--pad)) 20px;
      padding: 0 var(--pad) 24px;
      background: var(--slide-reader);
      color: var(--slide-reader-ink);
    }
    .slide-page[data-notes]:not(:has(> .viewer-nav))
      > .slide-words
      > .slide-head {
      padding-top: 14px;
    }
    /* Beside the button of the note, which floats over the lower edge. The curve that
       breaks the title is still there, and would push them down: for it they have no
       width. */
    .papers {
      position: static;
      grid-template-columns: min(100cqi - 68px, 420px);
      width: 0;
      max-height: none;
      margin-top: 18px;
      overflow: visible;
      gap: 8px;
    }
    .papers > .paper {
      padding: 10px 42px 11px 14px;
      font-size: 16px;
    }
    .papers > .paper:not([data-here]) {
      display: none;
    }
    .papers .button-icon {
      top: 1px;
    }
  }
</style>`
