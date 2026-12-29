import { html, raw } from 'hono/html'
import { SET } from '../site/springs'
import { BEAT, LIGHT, OPENING, REST } from './slide-opening'
import { NARROW } from './slide-page-style'

const narrow = NARROW.split(', ')
  .map((query) => `(${query})`)
  .join(' or ')
const beatDuration = BEAT + 300
/** What comes once the slides are lit, on any screen. A note is there that one is writing. */
const REST_OF_IT = `:is(${[
  '.site-header',
  '.viewer-author > :is(.viewer-actions, .follow-face, .viewer-edit)',
  '.viewer-nav',
  '.slide-page:not([data-writing]) > .viewer-note',
  '.papers',
].join(', ')})`

/**
 * How a page of slides opens (F03-AC286, F03-AC287), for as long as slide-opening-client.ts
 * says so. The sheet over the slides is what the logo has between its discs. The frame
 * under it is never wholly see-through: Chromium would not say that it has drawn its
 * slides, and not even once they are seen.
 */
export const slideOpeningStyle = html`<style>
  @media screen {
    /* It takes a press, which ends the opening: the slides would turn unseen. */
    [${OPENING}] .stage::after {
      content: '';
      position: absolute;
      z-index: 1;
      inset: 0;
      background: var(--background);
    }
    :is([${OPENING}=lit], [${OPENING}=whole]) .stage::after {
      pointer-events: none;
      opacity: 0;
      animation: opening-sheet 70ms linear ${BEAT}ms backwards;
    }
    [${OPENING}] .stage > iframe[data-translation-hold] {
      opacity: 0.001;
    }
    /* One that waits for its translation has a clock of its own. */
    :is([${OPENING}=lit], [${OPENING}=whole])
      .stage
      iframe:not([data-translation-hold]) {
      animation: opening-light ${LIGHT}ms ease-out ${BEAT}ms backwards;
    }
    :is([${OPENING}=lit], [${OPENING}=whole]) .slide-discs::before,
    :is([${OPENING}=lit], [${OPENING}=whole]) .slide-discs::after {
      animation: opening-beat ${beatDuration}ms;
    }
    @keyframes opening-sheet {
      from { opacity: 1; pointer-events: auto; }
      to { opacity: 0; }
    }
    @keyframes opening-light {
      0%, 30% { filter: brightness(1.9); }
      100% { filter: brightness(1); }
    }
    /* They let go no further than where they stay: their edges touch those of the
       slide, and would show beside it. */
    @keyframes opening-beat {
      0% {
        scale: 1;
        animation-timing-function: cubic-bezier(0.4, 0, 0.6, 1);
      }
      ${(BEAT / beatDuration) * 100}% {
        scale: 0.92;
        animation-timing-function: ${raw(SET.easing)};
      }
      100% {
        scale: 1;
      }
    }

    [${OPENING}] ${raw(REST_OF_IT)} {
      transition: opacity ${REST}ms ease-out;
    }
    /* A press where they will be is not for them yet. */
    :is([${OPENING}=blank], [${OPENING}=lit]) ${raw(REST_OF_IT)} {
      opacity: 0;
      pointer-events: none;
    }
    @media not (${raw(narrow)}) {
      [${OPENING}] :is(.slide-about, .slide-lists, .site-footer) {
        transition: opacity ${REST}ms ease-out;
      }
      :is([${OPENING}=blank], [${OPENING}=lit]) :is(.slide-about, .slide-lists, .site-footer) {
        opacity: 0;
        pointer-events: none;
      }
    }
  }
</style>`
