import { html, raw } from 'hono/html'
import { SLIDE_COLOURS } from '../decks/slide-colours'
import { slideColours } from './design-tokens'
import { NAME_SPACING } from './name-width'
import { POSTER_SIZES, SLIDE_ROW } from './poster-shape'

const colours = SLIDE_COLOURS.map(
  (name) => `[data-colours='${name}']{--slide-colour:${slideColours[name]}}`,
).join('')

const sizes = POSTER_SIZES.map(
  ({ wide, middle, half }, n) =>
    `[data-size='${n}']{--wide:${wide};--middle:${middle};--half:${half}}`,
).join('')

const digits = ['tens', 'ones', 'tenths', 'hundredths']
  .flatMap((place) =>
    Array.from(
      { length: 9 },
      (_, n) => `[data-${place}='${n + 1}']{--${place}:${n + 1}}`,
    ),
  )
  .join('')

/**
 * A slide and a poster (DESIGN.md, "かたちで、何か分かる" and "ポスター"):
 * components/Poster.tsx draws what these name.
 */
export const posterStyle = html`<style>
  ${raw(colours + sizes + digits)}
  /*
   * A slide has right angles and a thin edge laid inside it. Two discs look out
   * from behind its corners while it is looked at; it never grows or moves.
   */
  .slide {
    position: relative;
    display: block;
    isolation: isolate;
    color: inherit;
    text-decoration: none;
  }
  .slide::before,
  .slide::after {
    content: '';
    position: absolute;
    z-index: -1;
    /* As large beside every cover: its radius is 16% of the width. */
    width: 32%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--slide-colour);
    scale: 0;
    /* They reach over the covers beside it, which are pressed through them. */
    pointer-events: none;
  }
  .slide::before {
    left: 0;
    top: 0;
    translate: -50% -50%;
  }
  .slide::after {
    right: 0;
    bottom: 0;
    translate: 50% 50%;
  }
  /* Above the covers after it as well as those before it. Where nothing hovers, it is
     the one that is looked at (src/site/looked-slide-client.ts). */
  .slide:is(:focus-visible, [data-looked]) {
    z-index: 1;
  }
  .slide:is(:focus-visible, [data-looked])::before,
  .slide:is(:focus-visible, [data-looked])::after {
    scale: 1;
  }
  /* With a keyboard it is the one that has the focus, and no other. */
  :root:has(.slide:focus-visible)
    .slide[data-looked]:not(:focus-visible)::before,
  :root:has(.slide:focus-visible)
    .slide[data-looked]:not(:focus-visible)::after {
    scale: 0;
  }
  /* Until the cover is there, the sheet that waits for it stands alone (F03-AC303). */
  :root[data-covers]
    .slide:has(
      > [data-hold-name]:not([data-loaded]) > img[data-cover]:not([hidden])
    )::before,
  :root[data-covers]
    .slide:has(
      > [data-hold-name]:not([data-loaded]) > img[data-cover]:not([hidden])
    )::after {
    scale: 0;
  }
  @media (hover: hover) {
    .slide:hover {
      z-index: 1;
    }
    .slide:hover::before,
    .slide:hover::after {
      scale: 1;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .slide::before,
    .slide::after {
      transition: scale 90ms ease-in;
    }
    .slide:is(:hover, :focus-visible, [data-looked])::before,
    .slide:is(:hover, :focus-visible, [data-looked])::after {
      transition: scale var(--pop-time) var(--pop);
    }
  }
  /* On its way to its own page (src/site/open-slide-client.ts), which begins as it
     stands here. The link stays, and with it the focus. */
  .slide[data-away] > *,
  .slide[data-away]::before,
  .slide[data-away]::after,
  .slide-line:has(+ .slide[data-away] > .cover-author) > .slide-by {
    visibility: hidden;
  }
  /* The two discs as the mark of a slide, before the words that say who can open
     it (components/SlideState.tsx). */
  .slide-state {
    position: relative;
    padding-left: calc(1.5em + 9px);
    font: 700 var(--text-note) / 1.4 var(--font-head);
    white-space: nowrap;
  }
  .slide-state::before,
  .slide-state::after {
    content: '';
    position: absolute;
    width: 0.8em;
    height: 0.8em;
    border-radius: 50%;
  }
  .slide-state::before {
    left: 0;
    top: 0.125em;
    background: var(--slide-colour, var(--dash));
  }
  .slide-state::after {
    left: 0.7em;
    top: 0.475em;
    background: var(--slide-colour, var(--dash));
  }
  .slide-face {
    position: relative;
    display: block;
    aspect-ratio: 16 / 9;
    overflow: hidden;
    container-type: inline-size;
    background: var(--card);
  }
  .slide-face::after {
    content: '';
    position: absolute;
    inset: 0;
    box-shadow: inset 0 0 0 1.5px var(--border);
    pointer-events: none;
  }
  @media (forced-colors: active) {
    .slide-face::after {
      box-shadow: none;
      outline: 1px solid CanvasText;
      outline-offset: -1px;
    }
  }
  .slide-face > :is(img, canvas) {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .slide-face > img[hidden] {
    display: none;
  }
  /*
   * Whose slide it is: their face, whose middle is the upper left corner of the cover,
   * as the corners of the slide in the logo are the middles of its discs (F03-AC301).
   * In a list with faces a cover stands in by half of one, so that the faces begin
   * where the names over the list do.
   */
  .cover-author {
    --ring: 2.5px;
    position: absolute;
    left: 0;
    top: 0;
    translate: -50% -50%;
    box-sizing: border-box;
    width: clamp(20px, 12px + 10%, 52px);
    aspect-ratio: 1;
    container-type: inline-size;
    border-radius: 50%;
    outline: var(--ring) solid var(--background);
    background: var(--secondary);
    color: var(--foreground);
  }
  /* Drawn, not written: the words of the link are the title alone. */
  .cover-author::before {
    content: attr(data-initial);
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font: 800 46cqi / 1 var(--font-head);
  }
  .cover-author > img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
  }
  .cover-author > img[hidden] {
    display: none;
  }
  /* Colours to choose from (components/SlideColourChoice.tsx): the page of the
     slide made small, with the discs on two corners of the slide and its height
     as their radius. */
  /* Four to a row, and fewer where a name would lie over the next. */
  .colour-choice > fieldset {
    display: grid;
    grid-template-columns: repeat(
      auto-fill,
      minmax(max(100px, (100% - 50px) / 4), 1fr)
    );
    gap: 20px 16px;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }
  .colour-option {
    position: relative;
    margin: 0;
    cursor: pointer;
  }
  /* The mark itself lies unseen over the whole of its choice. */
  .colour-option > input {
    position: absolute;
    z-index: 2;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
  }
  .colour-option > span {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    justify-items: center;
    gap: 9px;
  }
  .colour-page {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 11;
    overflow: hidden;
    border-radius: var(--radius-sm);
    background: var(--card);
  }
  .colour-page > .slide-face {
    position: absolute;
    z-index: 1;
    left: 19%;
    top: 24.64%;
    width: 62%;
  }
  .colour-page::before,
  .colour-page::after {
    content: '';
    position: absolute;
    width: 69.75%;
    aspect-ratio: 1;
    border-radius: 50%;
  }
  .colour-page::before {
    left: -15.88%;
    top: -26.09%;
    background: var(--slide-colour);
  }
  .colour-page::after {
    left: 46.13%;
    top: 24.64%;
    background: var(--slide-colour);
  }
  /* The edge of the small page, over its discs. */
  .colour-option > span::before {
    content: '';
    position: absolute;
    z-index: 1;
    inset: 0 0 auto;
    aspect-ratio: 16 / 11;
    border-radius: var(--radius-sm);
    box-shadow: inset 0 0 0 1.5px var(--border);
    pointer-events: none;
  }
  /* A Japanese name stays whole, and may be a little wider than its page. */
  .colour-name {
    padding: 5px 12px;
    border-radius: var(--radius-full);
    font: 700 13px / 1.3 var(--font-head);
    text-align: center;
    word-break: keep-all;
    overflow-wrap: normal;
  }
  @media (hover: hover) {
    .colour-option:hover .colour-name {
      background: var(--secondary);
    }
  }
  .colour-option > :checked + span > .colour-name {
    background: var(--foreground);
    color: var(--background);
  }
  .colour-option > :checked + span > .colour-page {
    outline: 3.5px solid var(--foreground);
    outline-offset: 3px;
  }
  .colour-option > :focus-visible + span > .colour-page {
    outline: 4px solid var(--ring);
    outline-offset: 3px;
  }
  /* A press saves at once. The button is for a browser without scripts, and
     comes after a while where the script of this part did not. */
  .colour-choice > button {
    margin-top: 20px;
  }
  .colour-choice[data-ready] > button {
    display: none;
  }
  @media (scripting: enabled) {
    .colour-choice > button {
      animation: colour-button-release 4s step-end;
    }
  }
  @keyframes colour-button-release {
    from {
      visibility: hidden;
      height: 0;
      min-height: 0;
      margin-top: 0;
      padding-block: 0;
      border-width: 0;
    }
  }
  @media (max-width: 760px) {
    .colour-choice > fieldset {
      grid-template-columns: repeat(
        auto-fill,
        minmax(max(84px, (100% - 26px) / 3), 1fr)
      );
      gap: 16px 12px;
    }
    .colour-name {
      padding-inline: 8px;
      font-size: 12px;
    }
  }
  /* The title stands where there is no picture: none was given, or it failed
     and the script hid it (src/site/cover-fallback-client.ts). */
  .slide-title {
    position: absolute;
    inset: 0;
    display: -webkit-box;
    box-sizing: border-box;
    height: fit-content;
    max-height: 100%;
    margin: auto 0;
    padding: 0 7cqi;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 4;
    line-clamp: 4;
    font: 800 10cqi / 1.3 var(--font-head);
    word-break: auto-phrase;
  }
  @media (scripting: enabled) {
    .slide-face:has(> :is(img:not([hidden]), canvas)) > .slide-title {
      visibility: hidden;
    }
  }

  /* The newest gathering is as wide as the page, the others stand in twos. */
  .posters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: clamp(60px, 5.9vw, 92px) clamp(32px, 4.4vw, 64px);
  }
  .poster {
    display: grid;
    align-content: start;
    gap: clamp(8px, 1vw, 15px);
    min-width: 0;
  }
  .poster:first-child {
    grid-column: 1 / -1;
    gap: clamp(10px, 1.55vw, 22px);
  }
  /* Names stand on one line, and covers hang from one line. */
  .poster:not(:first-child) {
    grid-row: span 2;
    grid-template-rows: subgrid;
    row-gap: clamp(8px, 1vw, 15px);
  }
  .poster-name {
    align-self: end;
    margin: 0;
    container-type: inline-size;
  }
  /* Over the disc of the first cover under it. */
  :is(.poster, .gathering) > .poster-name {
    position: relative;
    z-index: 2;
  }
  /*
   * The name of a poster leads to its page, whose heading is the same name.
   * As wide as the covers under it, by the width of the name in ems. Set the
   * smallest it may be, it goes on in a second line. Any larger, the line runs on
   * far past the link, so that no face standing in for one that is not here yet,
   * however wide, breaks it and moves the covers.
   */
  .poster-name > * {
    --least: 34px;
    --most: min(25svh, 260px);
    --ems: calc(
      var(--tens, 0) * 10 + var(--ones, 0) + var(--tenths, 0) / 10 +
        var(--hundredths, 0) / 100
    );
    --size: clamp(var(--least), 100cqi / var(--ems), var(--most));
    display: grid;
    align-content: center;
    min-height: 44px;
    overflow-x: clip;
    color: inherit;
    font-size: var(--size);
    line-height: max(1.06em, 1.25 * var(--least));
    letter-spacing: ${NAME_SPACING}em;
    /* As wide as the letters are in the face: Chromium on Linux makes each a
       whole number of pixels otherwise, and a name can come out too wide. */
    text-rendering: geometricPrecision;
    text-decoration: none;
  }
  .poster-name > * > span {
    margin-right: calc(1000 * (var(--least) - var(--size)));
  }
  @container (max-width: 619px) {
    .poster-name > * {
      --least: 26px;
    }
  }
  @media (min-width: 761px) {
    .poster:not(:first-child) > .poster-name > * {
      --most: 110px;
    }
  }
  /* Half a face, by the width of the cover and of the face beside it. */
  :is(.poster-slides, .slide-list):has(.cover-author) > li {
    --face-out: clamp(10px, (6px + 5%) / 1.05, 26px);
    padding-left: var(--face-out);
  }
  .poster-slides:has(.cover-author) > li {
    padding-top: var(--face-out);
  }
  /*
   * The covers of two posters side by side begin at one height (F44-AC40), though
   * covers of different sizes have different faces over them. The room over the first
   * ones and half a face make 22px, which no face in half of the page needs more than:
   * here it is worked out from the width of all the covers of a row.
   */
  @media (min-width: 761px) {
    :is(.poster:not(:first-child), .posters-even > .poster) > .poster-slides {
      padding-top: 22px;
    }
    :is(.poster:not(:first-child), .posters-even > .poster)
      > .poster-slides:has(.cover-author) {
      padding-top: calc(
        22px -
          clamp(
            10px,
            (6px + (5% - 0.3px * (var(--half) - 1)) / var(--half)) / 1.05,
            22px
          )
      );
    }
  }
  /* Who spoke is written beside the face in the row of a phone alone. */
  .cover-name {
    display: none;
  }
  .poster-slides {
    display: grid;
    grid-template-columns: repeat(var(--half), minmax(0, 1fr));
    align-content: start;
    gap: 6px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .poster:first-child > .poster-slides {
    grid-template-columns: repeat(var(--wide), minmax(0, 1fr));
  }
  @media (max-width: 1099px) {
    .poster:first-child > .poster-slides {
      grid-template-columns: repeat(var(--middle), minmax(0, 1fr));
    }
  }
  @media (max-width: 760px) {
    .posters {
      grid-template-columns: minmax(0, 1fr);
    }
    .poster:not(:first-child) {
      grid-row: auto;
      grid-template-rows: none;
    }
    /*
     * The slides of a list stand in one row, which alone moves sideways, a slide at a
     * time (F44-AC60). It reaches from one edge of the screen to the other, and as
     * far over and under the covers as their discs do: what can be pressed there has
     * to lie over it. Without touches of its own it would let them through, and
     * Safari on a phone would not move it.
     */
    ul.slide-row {
      --beside: 18px;
      --discs: 70px;
      /* Over the names too, which take a part of that room. */
      --over: calc(var(--discs) - 26px);
      display: flex;
      /* A name of several lines goes upwards here too. */
      align-items: end;
      gap: 16px;
      margin: calc(-1 * var(--over)) calc(-1 * var(--beside))
        calc(-1 * var(--discs));
      padding: var(--over) var(--beside) var(--discs);
      overflow: auto hidden;
      overscroll-behavior-x: contain;
      scroll-padding-inline: var(--beside);
      scroll-snap-type: x mandatory;
      scrollbar-width: none;
    }
    .slide-row > li {
      flex: none;
      box-sizing: border-box;
      width: min(100% - ${SLIDE_ROW.next}px, ${SLIDE_ROW.most}px);
      scroll-snap-align: start;
    }
    /* It ends where the names do, whether or not its disc reaches on. */
    .slide-row > :last-child {
      scroll-snap-align: end;
    }
    ul.slide-row:not(:has(.cover-author)) {
      --over: var(--discs);
    }
    /* The face is as large as on the page of the slide. */
    .cover-author {
      --ring: 3.5px;
      width: 52px;
    }
    :is(.poster-slides, .slide-list):has(.cover-author) > li {
      --face-out: 26px;
    }
    .poster-slides:has(.cover-author) > li {
      padding-top: 0;
    }
    /* The name has a row of its own over the cover, and is pressed as the cover is. */
    .poster-slides .slide {
      display: grid;
      grid-template: auto auto / minmax(0, 1fr);
    }
    .poster-slides .slide > .cover-name {
      display: block;
      grid-row: 1;
      box-sizing: border-box;
      min-height: 26px;
      padding: 0 0 4px 35px;
      font: 700 var(--text-label) / 1.3 var(--font-head);
      overflow-wrap: anywhere;
    }
    .poster-slides .slide > :not(.cover-name),
    .poster-slides .slide::before,
    .poster-slides .slide::after {
      grid-row: 2;
    }
  }
</style>`
