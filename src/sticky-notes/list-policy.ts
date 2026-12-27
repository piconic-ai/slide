import type { ListNote } from './list'

/** Whether a listed note shows an external slide's cover, which redirects to its https source. */
export function showsExternalCover(
  notes: readonly Pick<ListNote, 'look'>[],
): boolean {
  return notes.some(
    ({ look }) =>
      look.kind === 'open' && look.slide.cover?.kind === 'external-talk',
  )
}

/** The list page's policy: base ends with img-src. */
export function noteListPolicy(
  base: string,
  notes: readonly Pick<ListNote, 'look'>[],
): string {
  return showsExternalCover(notes) ? base + ' https:' : base
}
