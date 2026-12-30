/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { NOTES_STAY } from '../sticky-notes/notes-away'
import { CURVE_STEPS } from './slide-page-style'

/**
 * The page of a slide, wherever the slide lives: the slide between two discs
 * (F03-AC293, F03-AC269 to F03-AC274), its author on the one at the upper left with what is
 * done with it, and the reader's notes on the one at the lower right. Under it stand the words in
 * one column, and last come other slides. The markup has the order in which they
 * are read; src/share/slide-page-style.ts lays them out for a wide screen and for
 * a narrow one.
 */
export const slidePageFrame = (
  parts: Readonly<{
    /** Who made the slide, with what a reader or they themselves do with it. */
    author: Child
    /** The slide, and what lies over it. */
    stage: Child
    /** The row of its pages. A slide on another site turns its own. */
    pages?: Child
    /** The button for a note of the reader. */
    note?: Child
    /** The title, and under it what the reader noted. */
    head: Child
    /** Whether there is any of that, which the slides make room for. */
    hasNotes?: boolean
    /** Whether they can be put away: the page has a menu ⋯ for it (F48-AC157). */
    canPutAway?: boolean
    /** The description, the links and the article. */
    words: Child
    /** Other slides. */
    lists: Child
  }>,
) => (
  <div
    class="viewer-layout slide-page"
    data-notes={
      parts.hasNotes ? (parts.canPutAway ? '' : NOTES_STAY) : undefined
    }
  >
    <div class="slide-discs" aria-hidden="true"></div>
    {parts.author}
    {parts.stage}
    {parts.pages}
    {parts.note}
    <div class="slide-words">
      <div class="slide-curve" aria-hidden="true">
        {Array.from({ length: CURVE_STEPS }, () => (
          <i></i>
        ))}
      </div>
      <div class="slide-head">{parts.head}</div>
      <div class="slide-about" id="slide-about">
        {parts.words}
      </div>
    </div>
    <div class="slide-lists">{parts.lists}</div>
    {/* For a moment at the upper edge (behind-the-clock-client.ts). */}
    <span class="notes-ground" aria-hidden="true" hidden></span>
  </div>
)
