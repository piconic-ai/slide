/**
 * What a list tells the page of a slide that was opened from it: what to show
 * until the slides are there (F53-AC4). It is kept for the tab.
 */
export const OPENED_SLIDE = 'opened-slide'

export type OpenedSlide = Readonly<{
  /** The page it is for: another one shows nothing of it. */
  path: string
  title: string
  /** Its letters; null where only the title is known. */
  picture: string | null
  /** Those of the picture of its author, where the list shows one (F53-AC21). */
  face?: string | null
}>

/**
 * The picture that the list showed, as it can be drawn before anything else of
 * the page: the letters of opened-picture-write.ts for so many pixels. Its address
 * would have the browser ask the service again, and a file would have to be read
 * first: both leave the place white for a moment.
 */
export const PICTURE_WIDTH = 480
export const PICTURE_HEIGHT = 270
/** So many pixels is a face wide and high, as its small copy is. */
export const FACE_SIDE = 96
