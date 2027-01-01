import { PICTURE_SIDE, PICTURE_SMALL_SIDE } from './picture-policy'

/**
 * Which copy of a face is asked for: the picture as kept (256 by 256), or
 * the small copy (96 by 96) for the places that show a face small.
 */
export type FaceSize = 'large' | 'small'

/** The size a request asks for with `s`: small for `s=96`, else large. */
export const faceSizeOf = (asked: string | undefined): FaceSize =>
  asked === String(PICTURE_SMALL_SIDE) ? 'small' : 'large'

/** The address of the small copy of the face a `facePath` address serves. */
export const smallFacePath = (path: string) =>
  `${path}${path.includes('?') ? '&' : '?'}s=${PICTURE_SMALL_SIDE}`

/**
 * Both copies of a face, for `srcset`: the browser loads the small one
 * wherever the size the face is shown at, times the screen's density, is
 * within it, and the large one elsewhere.
 */
export const faceSrcset = (path: string) =>
  `${smallFacePath(path)} ${PICTURE_SMALL_SIDE}w, ${path} ${PICTURE_SIDE}w`

/** `faceSrcset` of an address that may be missing, as a signal gives it. */
export const faceSrcsetOf = (path: string | null | undefined) =>
  path ? faceSrcset(path) : undefined

/**
 * The CSS width, in pixels, each place that shows a face small shows it at.
 * With `faceSrcset`, it decides which copy the browser loads there.
 */
export const FACE_SHOWN = {
  /** The author on a slide's card, and on a citation. */
  card: 20,
  /** The author beside the slides in the viewer, a little smaller on a phone. */
  viewerAuthor: 64,
  /** The signed-in person's icon in the header. */
  header: 44,
  /** A person in a list: people, blocks, the home carousel, the picker. */
  list: 48,
  /** The author on the cover of a slide, and on the small ones of a poster. */
  cover: 52,
  posterCover: 32,
} as const

/** `sizes` for a face shown `shown` pixels wide. */
export const faceSizes = (shown: number) => `${shown}px`

/**
 * What an image of a face is read from, where it is shown `shown` pixels wide, and
 * `onPhones` where the screen is 760px wide or less.
 */
export const faceSources = (path: string, shown: number, onPhones = shown) => ({
  src: path,
  srcset: faceSrcset(path),
  sizes:
    onPhones === shown
      ? faceSizes(shown)
      : `(max-width: 760px) ${faceSizes(onPhones)}, ${faceSizes(shown)}`,
})
