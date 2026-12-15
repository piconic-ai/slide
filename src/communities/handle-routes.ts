import { newestFirst } from '../links/gather'
import { servicePage } from '../site/service-page'
import type { Context } from 'hono'
import type { EventTalk } from '../links/link-page-store'
import type { CommunityLink } from './community'
import { currentOwner } from '../auth/owner-middleware'
import { homePagePolicy } from '../decks/pages'
import { linkedDecks } from './linked-decks-store'
import { sourceUrlOf } from '../events/event-url'
import { linkTargetOf } from '../links/link-address'
import { contentBaseOf } from '../preview/config'
import type { SharePath } from '../share/path'
import { alternateLinks, type Lang } from '../site/i18n'
import {
  allowedCommunityTitles,
  communityTitleCandidates,
  type CommunityTitleTranslation,
} from '../share/list-title-translation'
import { parseTranslationLimits } from '../translations/limits'
import { readTitleEligibility } from '../translations/title-eligibility-store'
import { langOf } from '../site/lang'
import {
  communityPageBody,
  communityPageTitle,
  communityTabPath,
  HOSTED_PREVIEW_LIMIT,
  type CommunityTab,
  type CommunityTabView,
} from './community-page'
import {
  PEOPLE_PER_PAGE,
  parsePeoplePage,
  peopleReaderOf,
} from '../follows/people'
import {
  communityFollowersFrame,
  communityFollowFrame,
  communityFollowState,
} from './follow-frames'
import { showCommunityEdit } from './edit-routes'
import { communityRole } from './role-store'
import { isFollowingCommunity } from './follow-store'
import {
  countCommunityFollowers,
  listCommunityFollowers,
} from './followers-store'
import { findCommunity, readCommunityTalks } from './page-store'

function communityAddDestination(link: CommunityLink, communityId: number) {
  const existing = link.externalTalks.find(
    (talk) => talk.managedCommunityId === communityId,
  )
  if (!existing)
    return {
      communityId,
      meetingUrl: sourceUrlOf(link, link.firstLinkHost),
      fromGathered: false,
    }
  const written = linkTargetOf(existing.meetingUrl)
  return {
    communityId,
    meetingUrl: existing.meetingUrl,
    fromGathered: !written.eventShaped && written.eventKey !== existing.key,
  }
}

/** A share path that names a handle: not a redirect, and readable. */
export type HandlePath = Exclude<SharePath, { kind: 'redirect' | 'invalid' }>

/**
 * The part of a community's page a path under its handle opens: the links
 * at `/@handle`, the slides at `/@handle/slides`, the followers at
 * `/@handle/followers`; `edit` is the editing page. Any other path is not
 * a community's.
 */
export type CommunityPath =
  | Readonly<{ kind: 'tab'; tab: CommunityTab }>
  | Readonly<{ kind: 'edit' }>

export function communityPathOf(path: HandlePath): CommunityPath | null {
  if (path.kind === 'profile') return { kind: 'tab', tab: 'links' }
  if (path.kind === 'people' && path.list === 'followers')
    return { kind: 'tab', tab: 'followers' }
  if (path.kind === 'deck' && path.slug === 'slides')
    return { kind: 'tab', tab: 'slides' }
  if (path.kind === 'deck' && path.slug === 'edit') return { kind: 'edit' }
  return null
}

/** The id of a community as `handles` keeps it, read as its number. */
const communityIdOf = (id: string) =>
  /^[1-9][0-9]{0,15}$/u.test(id) && Number.isSafeInteger(Number(id))
    ? Number(id)
    : null

export function listTranslationCaps(setting: unknown) {
  const limits = parseTranslationLimits(setting)
  return limits.kind === 'on' ? limits.caps : undefined
}

export async function communityTitleTranslation(
  env: Env,
  talks: Parameters<typeof communityTitleCandidates>[0],
  lang: Lang,
): Promise<CommunityTitleTranslation | undefined> {
  const caps = listTranslationCaps(env.TRANSLATION_LIMITS)
  if (!caps) return
  const candidates = communityTitleCandidates(talks, lang, caps)
  if (!candidates.size) return
  const eligibility = await readTitleEligibility(env.DB, [...candidates.keys()])
  return allowedCommunityTitles(candidates, eligibility, caps)
}

function communityPagePolicy(view: CommunityTabView, contentBase: URL | null) {
  const base = homePagePolicy(contentBase)
  if (view.kind !== 'links') return base
  const covers = view.links.some((link) => link.externalTalks.length > 0)
  return covers ? base + ' https:' : base
}

/**
 * What `/@handle` and the paths under it show when a community holds the
 * handle (docs/dev/f30-handles.md): the community's page and its tabs.
 * The talks of people the viewer muted or blocked are left out of the lists
 * and the counts (F30-AC38).
 */
export async function showCommunity<E extends { Bindings: Env }>(
  c: Context<E>,
  input: Readonly<{ communityId: string; path: HandlePath }>,
  unavailable: () => Response | Promise<Response>,
): Promise<Response> {
  const communityId = communityIdOf(input.communityId)
  const at = communityPathOf(input.path)
  if (communityId === null || at === null) return unavailable()
  if (at.kind === 'edit') return showCommunityEdit(c, communityId, unavailable)
  const url = new URL(c.req.url)
  const page =
    at.tab === 'followers' ? parsePeoplePage(url.searchParams.get('page')) : 1
  if (page === null) return unavailable()
  const database = c.env.DB
  const community = await findCommunity(database, communityId)
  if (!community) return unavailable()
  const viewer = (await currentOwner(c))?.userId ?? null
  const followersOf = { communityId, viewer }
  const [talks, followers, role, following, people] = await Promise.all([
    readCommunityTalks(database, communityId, viewer),
    countCommunityFollowers(database, followersOf),
    communityRole(database, communityId, viewer),
    viewer === null
      ? false
      : isFollowingCommunity(database, { userId: viewer, communityId }),
    at.tab === 'followers'
      ? listCommunityFollowers(database, {
          ...followersOf,
          limit: PEOPLE_PER_PAGE,
          offset: (page - 1) * PEOPLE_PER_PAGE,
        })
      : [],
  ])
  const lang = langOf(c)
  const linked =
    at.tab === 'links'
      ? await linkedDecks(
          database,
          talks.links.flatMap((link) =>
            link.externalTalks.flatMap((talk) =>
              talk.linkedDeckId ? [talk.linkedDeckId] : [],
            ),
          ),
          viewer,
        )
      : new Map<string, never>()
  let view: CommunityTabView =
    at.tab === 'links'
      ? {
          kind: 'links',
          links: talks.links.flatMap((link) => {
            const local = new Map<
              string,
              EventTalk & {
                removeLink?: { id: number; communityId: number }
              }
            >(link.talks.map((talk) => [talk.deckId, talk]))
            const external = link.externalTalks.filter(
              (talk) => !talk.linkedDeckId,
            )
            for (const row of link.externalTalks) {
              const deck = row.linkedDeckId && linked.get(row.linkedDeckId)
              if (!deck) continue
              const removeLink =
                row.managedCommunityId === null
                  ? undefined
                  : {
                      id: row.id,
                      communityId: row.managedCommunityId,
                    }
              local.set(deck.deckId, {
                ...(local.get(deck.deckId) ?? deck),
                removeLink,
              })
            }
            if (!local.size && !external.length) return []
            return [
              {
                ...link,
                talks: [...local.values()].sort(newestFirst),
                addTo: role ? communityAddDestination(link, communityId) : null,
                externalTalkCount: external.length,
                externalTalks: external.slice(0, 3),
              },
            ]
          }),
        }
      : at.tab === 'slides'
        ? {
            kind: 'slides',
            slides: talks.slides,
            translation: await communityTitleTranslation(
              c.env,
              talks.slides,
              lang,
            ),
          }
        : {
            kind: 'followers',
            list: communityFollowersFrame(
              {
                handle: community.handle,
                people,
                page,
                total: followers,
                reader: peopleReaderOf(viewer, viewer),
              },
              lang,
            ),
          }
  if (view.kind === 'links') {
    const shown = view.links.flatMap((link) =>
      link.talks.slice(0, HOSTED_PREVIEW_LIMIT),
    )
    view = {
      ...view,
      translation: await communityTitleTranslation(c.env, shown, lang),
    }
  }
  const contentBase = contentBaseOf(c.env)
  c.header('Link', alternateLinks(c.env.PUBLIC_ORIGIN, new URL(c.req.url)))
  c.header('Cache-Control', 'private, no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header(
    'Content-Security-Policy',
    communityPagePolicy(view, contentBase).replace(
      "style-src 'unsafe-inline'",
      "style-src 'self'",
    ),
  )
  return c.html(
    await servicePage(
      c,
      communityPageTitle(community),
      communityPageBody(
        {
          community,
          reader: {
            role,
            follow: communityFollowFrame(
              {
                state: communityFollowState(viewer, following),
                handle: community.handle,
                name: community.name,
                back: communityTabPath(community.handle, at.tab),
              },
              lang,
            ),
          },
          counts: {
            links:
              view.kind === 'links' ? view.links.length : talks.links.length,
            slides: talks.slides.length,
            followers,
          },
          view,
          contentBase,
        },
        lang,
      ),
      'wide',
    ),
  )
}
