import { AS_SMALL, posterSize, wideCoverSizes } from '../site/poster-shape'

/** Under a cover that has its notes beside it on a phone, and below it elsewhere. */
const WITH_MEMOS = [
  `(max-width: 760px) ${AS_SMALL}`,
  '(max-width: 999px) calc((100vw - 86px) / 2)',
  'min((100vw - 112px) / 3, 450px)',
].join(', ')

/** Two in a row on a phone are wider than the smaller image is for on a wide one. */
const TWO_ON_A_PHONE = '(min-width: 523px) calc((100vw - 42px) / 2)'

/**
 * How the covers of a day stand (activity.css): the newest day is a poster as wide
 * as the page, with three in a row at least, and the days before it have four. This
 * file reaches the browser and reads nothing.
 */
export function dayShape(slides: number, newest: boolean) {
  const row = Math.max(slides, newest ? 3 : 4)
  const few = slides <= 3
  return {
    /** Which of the sizes of a poster it has. */
    size: posterSize(row),
    /** On a phone too few for three in a row: there are two. */
    few,
    /** On a phone the first cover of the newest day has a row of its own. */
    lead: newest && few && slides % 2 === 1,
    sizes: [
      ...wideCoverSizes(row, 'first'),
      ...(few ? [TWO_ON_A_PHONE] : []),
      AS_SMALL,
    ].join(', '),
  }
}

/** How wide a cover is shown, for the browser to choose its image by. */
export function shownSizes(
  { lead, sizes }: ReturnType<typeof dayShape>,
  { memos, first }: Readonly<{ memos: boolean; first: boolean }>,
) {
  if (memos) return WITH_MEMOS
  return lead && first
    ? `(max-width: 760px) calc(100vw - 36px), ${sizes}`
    : sizes
}
