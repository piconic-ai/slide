import { html, raw } from 'hono/html'
import { NARROW } from '../share/slide-page-style'

/**
 * The page of a slide before it is here, over a list whose cover moves to where
 * the slide will be (src/site/open-slide-client.ts). slide-page-style.ts lays its
 * parts out as those of the page itself, the discs too.
 */
export const openSlideStyle = html`<style>
  .opening {
    position: fixed;
    inset: 0;
    z-index: 100;
    overflow: hidden;
    touch-action: none;
  }
  .opening-veil {
    position: absolute;
    inset: 0;
    background: var(--background);
  }
  /*
   * Safari on iOS 26 shows the list also behind its bar, below what it calls the
   * window, and goes on there with the colour it finds at the edge. It looks for one
   * no more once it leaves the page, when the veil has only begun to come, so this is
   * there from the first frame. Less of it, in height or in opacity, is not found.
   */
  .opening-floor {
    position: absolute;
    inset: auto 0 0;
    height: 12px;
    background: var(--background);
    opacity: 0.1;
  }
  /* Over the discs, as on the page. */
  .opening > .site-header {
    position: relative;
    z-index: 1;
  }
  .opening-room {
    position: relative;
    isolation: isolate;
  }
  /* The slide comes from the list over all that stands around its place, and the
     discs behind it go under that. */
  .opening-discs {
    z-index: -1;
    transform-origin: 0 0;
  }
  /* They are elements here, which can be moved as well as grow. */
  .opening-discs::before,
  .opening-discs::after {
    content: none;
  }
  .opening .stage {
    z-index: 7;
    aspect-ratio: 16 / 9;
    transform-origin: 0 0;
  }
  /* The author comes along on the corner of the slide, over it (F53-AC23). What else
     stands in their row goes under it. */
  .opening .viewer-author {
    z-index: auto;
  }
  .opening .viewer-author > :not(.author-link) {
    z-index: 6;
  }
  .opening .author-link > * {
    z-index: 8;
  }
  .opening .author-face {
    transform-origin: 0 0;
  }
  /* Of an event that a list has no name for, nobody can say how many lines it takes
     beside the slide, and so not where the marks under it stand. */
  .opening .author-event:has(> :empty) ~ .viewer-actions {
    visibility: hidden;
  }
  @media ${raw(NARROW)} {
    .opening .author-event:has(> :empty) ~ .viewer-actions {
      visibility: visible;
    }
  }
  /* The page has no line around the slide. */
  :is(.opening .slide-face, .opened-cover)::after {
    content: none;
  }
</style>`
