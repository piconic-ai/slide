import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { decks, deployments, externalSlides } from '../db/schema'

import { notHidden } from '../publication/visibility-store'
import { notBlockedBy } from '../blocks/store'
import { notMutedBy } from '../mutes/store'

export const listedDeckVisibleTo = (viewer: string | null) =>
  and(notHidden, notMutedBy(viewer), notBlockedBy(viewer))

export const readyListedVersion = and(
  eq(deployments.id, decks.public_deployment_id),
  eq(deployments.deck_id, decks.id),
  eq(deployments.state, 'ready'),
)

export const visibleSharedDeployment = and(readyListedVersion, notHidden)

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
