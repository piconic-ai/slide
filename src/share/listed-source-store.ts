import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { decks, deployments, externalSlides } from '../db/schema'

export const readyListedVersion = and(
  eq(deployments.id, decks.public_deployment_id),
  eq(deployments.deck_id, decks.id),
  eq(deployments.state, 'ready'),
)

export const publishedExternalSource = and(
  eq(externalSlides.deck_id, decks.id),
  isNull(externalSlides.released_at),
  isNotNull(externalSlides.published_at),
  isNull(decks.deleted_at),
  isNull(decks.paused_at),
)

export const hasListedSource = or(
  isNotNull(deployments.id),
  isNotNull(externalSlides.deck_id),
)
export const listedTitle = sql<
  string | null
>`coalesce(${externalSlides.title}, ${deployments.title})`
export const listedAt = sql<number>`coalesce(${externalSlides.published_at}, ${deployments.ready_at})`
