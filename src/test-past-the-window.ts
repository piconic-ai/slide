import type { Page } from 'playwright'

/**
 * How far, in pixels, the widest part of a page goes past the window: 0 or less
 * when nothing does. The page of a slide cuts off at the sides of its `main`
 * what goes past, for its discs, so the width of the document does not tell.
 * What a part scrolls inside itself is no matter, nor where a closed menu keeps
 * what is not seen.
 */
export const pastTheWindow = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const held = (part: Element | null): boolean =>
      part !== null &&
      part.localName !== 'main' &&
      (getComputedStyle(part).overflowX !== 'visible' ||
        held(part.parentElement))
    return Math.max(
      document.documentElement.scrollWidth - innerWidth,
      ...[...document.querySelectorAll('main *')]
        .filter(
          (part) =>
            part.getClientRects().length &&
            part.checkVisibility() &&
            !held(part.parentElement),
        )
        .map((part) => part.getBoundingClientRect())
        .map(({ left, right }) => Math.max(right - innerWidth, -left)),
    )
  })
