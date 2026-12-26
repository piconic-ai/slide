import { html } from 'hono/html'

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
  /* Over the discs, as on the page. */
  .opening > .site-header {
    position: relative;
    z-index: 1;
  }
  .opening-room {
    position: relative;
  }
  .opening .viewer-author {
    visibility: hidden;
  }
  .opening .stage {
    aspect-ratio: 16 / 9;
    transform-origin: 0 0;
  }
  /* The page has no line around the slide. */
  :is(.opening .slide-face, .opened-cover)::after {
    content: none;
  }
</style>`
