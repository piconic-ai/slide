import type { ShownWords } from '../translations/shown-words'
import { logoPath, type Community } from './community'

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * The first letter of a name as a person sees it (one grapheme, so an emoji
 * or a letter with marks stays whole), in upper case where it has one.
 */
export function initialOf(name: string): string {
  const first = segmenter.segment(name.trim())[Symbol.iterator]().next()
  return first.done ? '' : first.value.segment.toUpperCase()
}

/** The sizes a logo is drawn at: a list, the community's page, a line, a row. */
export type LogoSize = 64 | 48 | 32 | 28

/** A community's logo at a size: its uploaded one, or its initial. */
export const logoInput = (
  community: Pick<Community, 'id' | 'name' | 'logoAt'>,
  size: LogoSize,
  /** What its reader is shown it is called. */
  name: ShownWords = { text: community.name },
) => ({
  name,
  logoUrl:
    community.logoAt === null ? null : logoPath(community.id, community.logoAt),
  size,
})
