import { routeOf } from '@/zero/shared'
import type { ListNote, NoteImage } from './list'

function isExternalCover(image: NoteImage) {
  return (
    image.kind === 'image' &&
    image.url.startsWith(
      routeOf('GET /covers/external-talk/:id', { params: { id: '' } }),
    )
  )
}

/** Whether a listed note shows an external slide's cover, which redirects to its https source. */
export function showsExternalCover(
  notes: readonly Pick<ListNote, 'look'>[],
): boolean {
  return notes.some(
    ({ look }) =>
      look.kind === 'open' &&
      (isExternalCover(look.cover) || isExternalCover(look.pageImage)),
  )
}

/** The list page's policy: base ends with img-src. */
export function noteListPolicy(
  base: string,
  notes: readonly Pick<ListNote, 'look'>[],
): string {
  return showsExternalCover(notes) ? base + ' https:' : base
}
