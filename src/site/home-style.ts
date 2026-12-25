import { html } from 'hono/html'

/**
 * The top page under its posters (DESIGN.md, "一覧"): the new slides, the
 * newest people and communities. The posters and the slides themselves are in
 * poster-style.ts.
 */
export const homeStyle = html`<style>
  .home-band {
    margin-top: clamp(84px, 9vw, 136px);
  }
  .home-band > h2 {
    margin: 0 0 clamp(26px, 2.9vw, 42px);
    font-size: var(--text-large);
    line-height: 1.2;
  }
  .home-band > .home-label {
    margin-bottom: 0;
    font: 700 var(--text-label) / 1.4 var(--font-head);
  }
  .home-more {
    margin-top: clamp(34px, 3.2vw, 48px);
  }
  .home-more[hidden] {
    display: none;
  }
  /* It is there before it has anything to say, so that this is read out. */
  .home-more > p {
    margin: 0 0 12px;
  }
  .home-more > p:empty {
    margin: 0;
  }
  .home-more > button[aria-busy='true'],
  .plus[aria-busy='true'] {
    cursor: progress;
  }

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
  /*
   * The page brings five of them, a row of the widest screen. Any other shows a
   * row, or two rows of two, until more are asked for; the way to more is there
   * while some are hidden or not here yet.
   */
  .home-slides:not([data-more]) > .home-more {
    display: none;
  }
  @media (max-width: 1679px), (max-height: 480px) {
    .home-slides:not([data-open]) .slide-list > :nth-child(5) {
      display: none;
    }
    .home-slides:not([data-open])[data-count='5'] > .home-more {
      display: block;
    }
  }
  @media (min-width: 761px) and (max-width: 1099px) and (min-height: 481px) and (orientation: landscape) {
    .home-slides:not([data-open]) .slide-list > :nth-child(4) {
      display: none;
    }
    .home-slides:not([data-open])[data-count='4'] > .home-more {
      display: block;
    }
  }
  /* Without scripts there is no way to more: everything the page has shows. */
  @media (scripting: none) {
    .home-slides:not([data-open]) .slide-list > :nth-child(n) {
      display: list-item;
    }
    .home-more,
    .home-slides:not([data-open])[data-count] > .home-more,
    button.plus {
      display: none;
    }
  }
  @media (max-width: 600px) {
    .slide-list {
      --disc: 14px;
      gap: 22px 14px;
    }
  }

  /* Faces in one row, which alone moves sideways when it is wider than the
     page. The room on the right and below holds the marks that look out. */
  .newcomers {
    display: flex;
    gap: clamp(22px, 3.6vw, 56px);
    margin: 0;
    padding: 3px 9px 10px 3px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: thin;
    list-style: none;
  }
  .newcomer {
    --face: clamp(104px, 9.6vw, 140px);
    position: relative;
    flex: none;
    width: var(--face);
  }
  .newcomer > a {
    display: block;
    color: inherit;
    font: 700 16px / 1.35 var(--font-head);
    text-align: center;
    text-decoration: none;
  }
  .newcomer-face {
    position: relative;
    display: grid;
    place-items: center;
    aspect-ratio: 1;
    margin-bottom: 12px;
    border-radius: 50%;
    overflow: hidden;
    background: var(--secondary);
    font: 800 44px / 1 var(--font-head);
  }
  .newcomer-face > img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .newcomer-face > img[hidden] {
    display: none;
  }
  .newcomer-name {
    display: block;
    overflow-wrap: anywhere;
  }
  .newcomer > .follow-offer {
    position: absolute;
    top: calc(var(--face) - 36px);
    right: -9px;
  }

  /* Communities are words. */
  .words {
    display: flex;
    flex-wrap: wrap;
    gap: 6px clamp(26px, 3.6vw, 56px);
    margin: 0;
    padding: 0;
    list-style: none;
    font: 800 clamp(30px, 4.6vw, 66px) / 1.3 var(--font-head);
    letter-spacing: -0.01em;
  }
  .words > li {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .words > li > a {
    display: grid;
    align-items: center;
    min-width: 0;
    min-height: 44px;
    word-break: auto-phrase;
    color: inherit;
    text-decoration: none;
  }

  /* To follow: a black circle in a target of 44px, yellow while it is on. */
  .plus {
    display: grid;
    flex: none;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }
  .plus > svg {
    box-sizing: border-box;
    width: 34px;
    height: 34px;
    padding: 8px;
    border-radius: 50%;
    outline: 4px solid var(--background);
    background: var(--primary);
    fill: none;
    stroke: var(--primary-foreground);
    stroke-width: 4.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .plus[aria-pressed='true'] > svg {
    background: var(--on);
    stroke: var(--foreground);
  }
  @media (hover: hover) {
    .plus:hover:not([aria-pressed='true']) > svg {
      background: var(--primary-hover);
    }
  }
</style>`
