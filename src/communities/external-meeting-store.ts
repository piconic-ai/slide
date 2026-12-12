import { and, eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/d1'
import {
  communities,
  externalTalks,
  handles,
  lumaEventAliases,
} from '../db/schema'
import { githubRepoUrlOf } from '../links/github-repo'
import { linkHostOf } from '../links/gather'
import { linkTargetOf, type LinkTarget } from '../links/link-address'
import { mayManageExternalTalks } from './role-store'
import { shownEventKey } from '../links/link-page-store'
import {
  listedStoredTalk,
  visibleStoredTalk,
  meetingInCommunity,
} from './external-membership-store'

/** The written event takes precedence over the event at F45's redirect destination. */
function meetingKey(
  database: D1Database,
  target: LinkTarget,
  canonical: string | null,
  luma: boolean,
) {
  const { eventKey, gatherKey } = target
  if (luma)
    return sql<string>`coalesce((SELECT ${lumaEventAliases.event_key} FROM ${lumaEventAliases}
    WHERE ${lumaEventAliases.alias_key} = ${eventKey}), ${eventKey})`
  if (target.eventShaped) return sql<string>`${eventKey ?? gatherKey}`
  const choices = []
  for (const key of new Set([eventKey, canonical])) {
    if (key === gatherKey) break
    if (key !== null)
      choices.push(sql`coalesce((${shownEventKey(database, key).getSQL()}),
        (SELECT ${externalTalks.gather_key} FROM ${externalTalks}
         WHERE ${externalTalks.gather_key} = ${key}
           AND ${visibleStoredTalk(sql<string>`${key}`)}
         LIMIT 1))`)
  }
  if (!choices.length) return sql<string>`${gatherKey}`
  return sql<string>`coalesce(${sql.join(choices, sql`, `)}, ${gatherKey})`
}

/** Resolve the current page and the keys of its saved talks in the statement that uses them. */
export function externalMeeting(
  database: D1Database,
  url: string,
  viewer: string | null = null,
) {
  const target = linkTargetOf(url)
  const canonical = linkTargetOf(`https://${target.rest}`).eventKey
  const luma = target.eventShaped && target.rest.startsWith('luma.com/')
  const key = meetingKey(database, target, canonical, luma)
  const page = drizzle(database)
    .select({ key: key.as('external_meeting_key') })
    .from(sql`(SELECT 1)`)
    .as('meeting')
  const pageKey = sql<string>`${page.key}`
  const keys = [sql`SELECT ${pageKey}`]
  if (luma) {
    keys.push(
      sql`SELECT ${lumaEventAliases.alias_key} FROM ${lumaEventAliases} WHERE ${lumaEventAliases.event_key} = ${pageKey}`,
    )
  } else if (canonical && canonical !== target.gatherKey) {
    // A root event and the gathered page used before publication can differ by a final slash.
    keys.push(
      sql`SELECT ${target.gatherKey} WHERE ${pageKey} = ${canonical}`,
      sql`SELECT ${canonical} WHERE ${pageKey} = ${target.gatherKey}`,
    )
  }
  const gathering = sql`${externalTalks.gather_key} IN (${sql.join(keys, sql` UNION ALL `)})`
  const visible = and(gathering, visibleStoredTalk(pageKey, viewer))
  const listed = and(gathering, listedStoredTalk(pageKey, viewer))
  return { page, key: pageKey, gathering, visible, listed }
}

export const externalTalkDestinations = (
  database: D1Database,
  userId: string,
  url?: string,
) => {
  const allowed = mayManageExternalTalks(communities.id, userId)
  const choices = drizzle(database)
    .select({
      id: communities.id,
      name: communities.name,
      handle: handles.handle,
    })
    .from(communities)
    .innerJoin(
      handles,
      and(
        eq(handles.owner_kind, 'community'),
        eq(handles.owner_id, sql`CAST(${communities.id} AS TEXT)`),
      ),
    )
  if (url === undefined)
    return choices.where(allowed).orderBy(communities.id).all()
  const { page, key } = externalMeeting(database, url)
  return choices
    .crossJoin(page)
    .where(
      and(
        allowed,
        meetingInCommunity(
          communities.id,
          { host: linkHostOf(url), repoUrl: githubRepoUrlOf(url) },
          key,
        ),
      ),
    )
    .orderBy(communities.id)
    .all()
}
