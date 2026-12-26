/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { CURVE_STEPS } from './slide-page-style'

/**
 * The page of a slide, wherever the slide lives: the slide between two discs
 * (F03-AC224 to F03-AC239), its author on the one at the upper left, and what a
 * reader does with it on the one at the lower right. Under it stand the words in
 * one column, and last come other slides. The markup has the order in which they
 * are read; src/share/slide-page-style.ts lays them out for a wide screen and for
 * a narrow one.
 */
export const slidePageFrame = (
  parts: Readonly<{
    /** Who made the slide, with what a reader or they themselves do here. */
    author: Child
    /** The slide, and what lies over it. */
    stage: Child
    /** The row of its pages. A slide on another site turns its own. */
    pages?: Child
    /** What a reader does with the slide. */
    marks: Child
    /** The title, the description, the links and the article. */
    words: Child
    /** Other slides. */
    lists: Child
  }>,
) => (
  <div class="viewer-layout slide-page">
    <div class="slide-discs" aria-hidden="true"></div>
    {parts.author}
    {parts.stage}
    {parts.pages}
    {parts.marks}
    <div class="slide-words">
      <div class="slide-curve" aria-hidden="true">
        {Array.from({ length: CURVE_STEPS }, () => (
          <i></i>
        ))}
      </div>
      {parts.words}
    </div>
    <div class="slide-lists">{parts.lists}</div>
  </div>
)
