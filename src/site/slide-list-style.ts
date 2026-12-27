import { html } from 'hono/html'

/**
 * A list of slides (DESIGN.md, "一覧"): components/SlideCard.tsx draws what these
 * name, and components/HomeSlideCard.tsx on the top page. A slide itself is in
 * poster-style.ts.
 */
export const slideListStyle = html`<style>
  /*
   * Covers and names only. How many stand in a row follows the screen: one of
   * 760px or less, an upright one and a low one are not wide.
   */
  .slide-list {
    --disc: clamp(38px, 3.4vw, 54px);
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(48px, 4.4vw, 70px) clamp(40px, 3.9vw, 60px);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .slide-list .slide {
    --disc: inherit;
  }
  /* The discs of the last cover of a row reach past the screen, which does not
     begin to scroll sideways for them. */
  main:has(.slide-list) {
    overflow-x: clip;
  }
  :is(.slide, .note-image) > .deck-cover {
    /* What stands behind a cover: white here also once its image has failed. */
    --stage: var(--card);
    container-type: inline-size;
    margin: 0;
    background: var(--card);
  }
  :is(.slide, .note-image) > .deck-cover > .deck-cover-name {
    max-height: 100%;
    padding: 0 7cqi;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    color: var(--foreground);
    font: 800 10cqi / 1.3 var(--font-head);
    text-align: left;
    word-break: auto-phrase;
  }
  .slide-by {
    position: relative;
    display: block;
    min-height: 44px;
    box-sizing: border-box;
    padding: 11px 0;
    color: inherit;
    font: 700 var(--text-label) / 1.3 var(--font-head);
    overflow-wrap: anywhere;
    text-decoration: none;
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
      gap: 40px;
    }
  }

  /* The line over a list that says its titles are translated: the disc of the
     first cover reaches up to it, and goes behind its words. */
  [data-viewer-translation]:has(+ [data-list-panel] > .slide-list) {
    position: relative;
    z-index: 2;
  }
  [data-viewer-translation]:has(+ [data-list-panel] > .slide-list) p {
    background: var(--background);
  }

  /* Under a cover: who spoke, and at the right end what else can be done. It
     stands over the disc that looks out from the corner above it. On a phone the
     menu hangs from this line and is no wider (.action-menu). */
  .slide-line {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: start;
    min-height: 44px;
  }
  .slide-line > .slide-by {
    flex: 1 1 auto;
    min-width: 0;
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
