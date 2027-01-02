import { html } from 'hono/html'

/**
 * A list of slides (DESIGN.md, "一覧"): components/SlideCard.tsx draws what these
 * name, and components/HomeSlideCard.tsx on the top page. A slide itself is in
 * poster-style.ts, and so is the face on its corner.
 */
export const slideListStyle = html`<style>
  /*
   * Covers and names only. How many stand in a row follows the screen: one of
   * 760px or less, an upright one and a low one are not wide.
   */
  .slide-list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    /* Names of several lines go upwards: the covers of a row stand side by side. */
    align-items: end;
    gap: clamp(48px, 4.4vw, 70px) clamp(40px, 3.9vw, 60px);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* The discs of the last cover of a row reach past the screen, which does not
     begin to scroll sideways for them. */
  main:has(.slide-list, .poster-slides) {
    overflow-x: clip;
  }
  /* The faces stand in the room between the covers. The row of a phone has its own. */
  .slide-list:where(:has(.cover-author)) {
    column-gap: clamp(20px, 2vw, 34px);
  }
  .slide-list .cover-author {
    --ring: 3.5px;
  }
  .slide > .deck-cover {
    /* What stands behind a cover: white here also once its image has failed. */
    --stage: var(--card);
    container-type: inline-size;
    margin: 0;
    background: var(--card);
  }
  .slide > .deck-cover > .deck-cover-name {
    max-height: 100%;
    padding: 0 7cqi;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    color: var(--foreground);
    font: 800 10cqi / 1.3 var(--font-head);
    text-align: left;
    word-break: auto-phrase;
  }
  @media (min-width: 761px) and (min-height: 481px) and (orientation: landscape) {
    .slide-list {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }
  @media (min-width: 1100px) and (min-height: 481px) {
    .slide-list {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @media (min-width: 1680px) and (min-height: 481px) {
    .slide-list {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }
  @media (max-width: 600px) {
    .slide-list {
      grid-template-columns: minmax(0, 1fr);
      /* The disc under a cover ends before the next one. */
      gap: calc(16vw - 30px);
    }
  }

  /* Over a cover, as on the page of the slide: beside the face who spoke, and at the
     right end what else can be done. It stands over the discs that look out from the
     corners of the covers. On a phone the menu hangs from this line and is no wider
     (.action-menu). */
  .slide-line {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: end;
    min-height: 44px;
    pointer-events: none;
  }
  .slide-line > * {
    pointer-events: auto;
  }
  .slide-line > .slide-by {
    display: grid;
    align-content: end;
    /* No wider than the name: a press beside it, over the cover, is not meant for it. */
    flex: 0 1 auto;
    box-sizing: border-box;
    min-width: 44px;
    min-height: 44px;
    padding-bottom: 5px;
    color: inherit;
    font: 700 var(--text-label) / 1.3 var(--font-head);
    overflow-wrap: anywhere;
    text-decoration: none;
  }
  /* Beside the half of the face that stands over the cover. */
  .slide-line:has(+ .slide > .cover-author) > .slide-by {
    margin-left: calc(clamp(10px, 6px + 5%, 26px) + 9px);
  }
  @media (max-width: 760px) {
    .slide-line:has(+ .slide > .cover-author) > .slide-by {
      margin-left: 35px;
    }
  }
  /*
   * Slides that quote others, or are quoted: what joins them stands under each cover.
   * It may be of any length, so these covers hang from one line, and a name that is
   * longer than its cover is cut short.
   */
  .slide-list.citation-list {
    align-items: start;
  }
  .citation-list > li > .slide-line > .slide-by {
    display: block;
    overflow: hidden;
    padding-top: calc(39px - 1.3em);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Over the disc that looks out from the corner of the cover. */
  .citation-note {
    position: relative;
    z-index: 2;
    margin-top: 12px;
  }
  .citation-title {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    color: inherit;
    font: 700 var(--text-body) / 1.5 var(--font-head);
    overflow-wrap: anywhere;
    text-decoration: none;
  }
  /* As high in any language: nothing moves as it is translated. */
  .citation-row[data-translation-slug] .citation-title {
    height: 3em;
  }
  .citation-line {
    display: flex;
    flex-wrap: wrap;
    gap: 0 14px;
    margin: 4px 0 0;
    color: var(--muted-foreground);
    font-size: var(--text-note);
    line-height: 1.6;
    overflow-wrap: anywhere;
  }
  /* Three dots alone, that end near the edge of the cover. */
  .slide-line > .more-menu {
    margin: 0 -9px 0 auto;
  }
  .slide-line > .more-menu > summary > span {
    width: auto;
    height: auto;
    background: none;
    font-size: 28px;
  }
  /* On a phone too it opens under its button, at the right end. */
  .slide-line > .more-menu > .menu-items {
    right: 0;
    left: auto;
  }
</style>`
