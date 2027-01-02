'use client'

import { STICKY_FOLD, STICKY_MARK } from '../src/share/slide-marks'

/** A sheet of paper with a folded corner, the mark of a sticky note. */
export function StickyMark() {
  return (
    <svg className="sticky-mark" viewBox="0 0 28 28" aria-hidden="true">
      <path d={STICKY_MARK} />
      <path d={STICKY_FOLD} />
    </svg>
  )
}
