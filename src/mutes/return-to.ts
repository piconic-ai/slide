import { parseSharePath } from '../share/path'

/**
 * Where a mute form sends the reader back to: the slide they came from when
 * it is a deck or one of its pages, otherwise their own list.
 */
export function returnToSlide(input: unknown) {
  if (typeof input !== 'string') return '/my/slides'
  const path = parseSharePath(input)
  return path.kind === 'deck' || path.kind === 'page' ? input : '/my/slides'
}
