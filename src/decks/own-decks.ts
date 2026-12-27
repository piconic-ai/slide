import type { FrameRefusal } from '../external-slides/frame-policy'
import { externalSharePath } from '../external-slides/share-path'
import type { Publication } from '../publication/state'
import { z } from 'zod'
import { chosenColoursSchema } from './chosen-colours'
import { coloursOf, type SlideColours } from './slide-colours'

/** One of the author's own slides, as their lists show it. */
type HostedDeck = Readonly<{
  slug: string
  /** Whether readers can open it now: published, not paused, not hidden. */
  isPublic: boolean
  /** The version the list shows: the public one, or else the newest ready. */
  shown: Readonly<{
    deploymentId: string
    title: string | null
    coverPath: string | null
  }> | null
  /** When it last changed: its newest ready version, or else its creation. */
  updatedAt: number
  colours: SlideColours
}>

export type OwnDeck =
  | HostedDeck
  | Readonly<{
      slug: string
      isPublic: boolean
      updatedAt: number
      colours: SlideColours
      shown: null
      external: {
        title: string
        frameRefusal: FrameRefusal | null
        normalizedUrl: string
        /** Whether readers could open it once: then it is stopped, not a draft. */
        wasPublic: boolean
      }
    }>

/** A row of the list query, before it is told apart into an OwnDeck. */
export const ownDeckRowSchema = z.object({
  id: z.string(),
  slug: z.string(),
  created_at: z.number(),
  public_deployment_id: z.string().nullable(),
  paused_at: z.number().nullable(),
  hidden_at: z.number().nullable(),
  first_published_at: z.number().nullable(),
  shown_id: z.string().nullable(),
  shown_title: z.string().nullable(),
  shown_cover_path: z.string().nullable(),
  newest_ready_at: z.number().nullable(),
  external_title: z.string().nullable(),
  frame_refusal: z.enum(['frame-ancestors', 'x-frame-options']).nullable(),
  external_url: z.string().nullable(),
  external_published_at: z.number().nullable(),
  colours: chosenColoursSchema,
})

export type OwnDeckRow = z.infer<typeof ownDeckRowSchema>

export const toOwnDeck = (row: OwnDeckRow): OwnDeck => {
  const colours = row.colours ?? coloursOf(row.external_url ?? row.id)
  if (row.external_url !== null && row.external_title !== null) {
    return {
      slug: row.slug,
      isPublic:
        row.external_published_at !== null &&
        row.hidden_at === null &&
        row.paused_at === null,
      shown: null,
      updatedAt: row.external_published_at ?? row.created_at,
      colours,
      external: {
        title: row.external_title,
        frameRefusal: row.frame_refusal,
        normalizedUrl: row.external_url,
        wasPublic: row.first_published_at !== null || row.paused_at !== null,
      },
    }
  }
  return {
    slug: row.slug,
    isPublic:
      row.public_deployment_id !== null &&
      row.paused_at === null &&
      row.hidden_at === null,
    shown:
      row.shown_id === null
        ? null
        : {
            deploymentId: row.shown_id,
            title: row.shown_title,
            coverPath: row.shown_cover_path,
          },
    updatedAt: row.newest_ready_at ?? row.created_at,
    colours,
  }
}

/** A slide is named by its title, or by its URL name before it has one. */
export const ownDeckName = (deck: OwnDeck) =>
  'external' in deck ? deck.external.title : (deck.shown?.title ?? deck.slug)

/** Where publishing of an external slide stands, which has no versions. */
export const externalStateOf = (
  deck: Extract<OwnDeck, { external: unknown }>,
): Publication['kind'] =>
  deck.isPublic ? 'public' : deck.external.wasPublic ? 'paused' : 'draft'

/** The registered address of an external slide; null for an uploaded one. */
export const externalUrlOf = (deck: OwnDeck | undefined) =>
  deck && 'external' in deck ? deck.external.normalizedUrl : null

export type ShareableDeck = OwnDeck | Pick<OwnDeck, 'slug' | 'isPublic'>

export function ownDeckSharePath(handle: string, deck: ShareableDeck) {
  return 'external' in deck
    ? externalSharePath(handle, deck.external.normalizedUrl)
    : `/@${handle}/${deck.slug}`
}
