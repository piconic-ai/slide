'use client'

/**
 * A sheet of paper with a folded corner, the mark of a sticky note. On a page that
 * has one the sheet is filled (F48-AC90).
 */
export function StickyMark() {
  return (
    <svg className="sticky-mark" viewBox="0 0 28 28" aria-hidden="true">
      <path className="sticky-sheet" d="M4.5 4.5h19v12l-7 7h-12z" />
      <path className="sticky-fold" d="M23.5 16.5h-7v7" />
    </svg>
  )
}
