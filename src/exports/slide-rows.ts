// One row per slide of a person, as the list of their slides reads it, and
// what is made of a row. Pure.
import { externalSharePath } from '../external-slides/share-path'
import { chosenColoursSchema } from '../decks/chosen-colours'
import type { DeckSlug } from '../decks/deck-id'
import type { SlideColours } from '../decks/slide-colours'
import type { Handle } from '../share/handle'
import { sharePath } from '../share/path'
import { z } from 'zod'
import { parseDeckPublication } from '../publication/state'
import type { Publication } from '../publication/state'
import type { PointedVersion } from '../publication/store'
import { exportVersions, type ExportVersions } from './versions'

/** A row of the slide list query. */
export const slideRowSchema = z.object({
  id: z.string(),
  external_url: z.string().nullable(),
  external_title: z.string().nullable(),
  external_published_at: z.number().int().nullable(),
  slug: z.string(),
  created_at: z.number().int(),
  first_published_at: z.number().int().nullable(),
  paused_at: z.number().int().nullable(),
  hidden_at: z.number().int().nullable(),
  public_deployment_id: z.string().nullable(),
  resume_deployment_id: z.string().nullable(),
  pointed_id: z.string().nullable(),
  pointed_ready_at: z.number().int().nullable(),
  pointed_order: z.number().int().nullable(),
  pointed_title: z.string().nullable(),
  latest_id: z.string().nullable(),
  latest_ready_at: z.number().int().nullable(),
  latest_order: z.number().int().nullable(),
  latest_title: z.string().nullable(),
  has_article: z.number().int(),
  colours: chosenColoursSchema,
})
export type SlideRow = z.infer<typeof slideRowSchema>

export type SlideSummary = Readonly<{
  id: string
  externalUrl: string | null
  slug: string
  /** The registered source title or the title of the hosted version shown. */
  title: string | null
  publication: Publication['kind']
  hiddenByOperator: boolean
  createdAt: number
  firstPublishedAt: number | null
  versions: ExportVersions
  hasArticle: boolean
  /** The pair its author chose; null when they chose none. */
  colours: SlideColours | null
}>

function versionOf(row: SlideRow, name: 'pointed' | 'latest') {
  const id = row[`${name}_id`]
  const readyAt = row[`${name}_ready_at`]
  const order = row[`${name}_order`]
  return id === null || readyAt === null || order === null
    ? null
    : ({ deploymentId: id, readyAt, order } satisfies PointedVersion)
}

function slideContent(
  row: SlideRow,
): Pick<SlideSummary, 'publication' | 'title' | 'versions'> {
  if (row.external_url !== null)
    return {
      title: row.external_title,
      publication: row.external_published_at === null ? 'draft' : 'public',
      versions: { published: null, prepared: null },
    }
  const { publication } = parseDeckPublication({
    paused_at: row.paused_at,
    public_deployment_id: row.public_deployment_id,
    resume_deployment_id: row.resume_deployment_id,
    revision: 0,
  })
  const versions = exportVersions(
    publication,
    versionOf(row, 'pointed'),
    versionOf(row, 'latest'),
  )
  return {
    title: row.pointed_title ?? row.latest_title,
    publication: publication.kind,
    versions,
  }
}

/** What both the one-slide and whole-account exports need of a slide. */
export function summarizeSlide(row: SlideRow): SlideSummary {
  return {
    ...slideContent(row),
    id: row.id,
    externalUrl: row.external_url,
    slug: row.slug,
    hiddenByOperator: row.hidden_at !== null,
    createdAt: row.created_at,
    firstPublishedAt: row.first_published_at,
    hasArticle: row.has_article > 0,
    colours: row.colours,
  }
}

export function exportShareUrl(
  origin: string,
  handle: Handle,
  slug: string,
  externalUrl: string | null,
) {
  const path =
    externalUrl === null
      ? sharePath(handle, slug as DeckSlug)
      : externalSharePath(handle, externalUrl)
  return new URL(path, origin).href
}
