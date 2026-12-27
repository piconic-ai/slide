import { AS_SMALL, coverSizes, posterSize } from '../site/poster-shape'

/** Under a cover that has its notes beside it on a phone, and below it elsewhere. */
const WITH_MEMOS = [
  `(max-width: 760px) ${AS_SMALL}`,
  '(max-width: 999px) calc((100vw - 86px) / 2)',
  'min((100vw - 112px) / 3, 450px)',
].join(', ')

/**
 * How the covers of a day stand (activity.css): the newest day is a poster as wide
 * as the page, with three in a row at least, and the days before it have four. This
 * file reaches the browser and reads nothing.
 */
export function dayShape(slides: number, newest: boolean) {
  const row = Math.max(slides, newest ? 3 : 4)
  return {
    /** Which of the sizes of a poster it has. */
    size: posterSize(row),
    /** On a phone too few for three in a row: there are two. */
    few: slides <= 3,
    /** On a phone the first cover of the newest day has a row of its own. */
    lead: newest && slides <= 3 && slides % 2 === 1,
    sizes: coverSizes(row, 'first'),
  }
}

/** How wide a cover is shown, for the browser to choose its image by. */
export function shownSizes(
  { lead, sizes }: ReturnType<typeof dayShape>,
  { memos, first }: Readonly<{ memos: boolean; first: boolean }>,
) {
  if (memos) return WITH_MEMOS
  const own = sizes ?? AS_SMALL
  return lead && first ? `(max-width: 760px) calc(100vw - 36px), ${own}` : own
}
