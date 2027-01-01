import { createHash } from 'node:crypto'
import { drizzle } from 'drizzle-orm/d1'
import { OPEN_SIGNUP_INVITER } from '../../src/auth/signup-mode'
import { authUser } from '../../src/db/auth-schema'
import {
  accounts,
  articles,
  citations,
  communities,
  communityAdmins,
  communityFollows,
  communityLinks,
  decks,
  deployments,
  events,
  externalTalks,
  follows,
  handles,
  invitedEmails,
  notifications,
  profilePictures,
  profiles,
  relatedLinks,
  stickyNotes,
  uploadFiles,
} from '../../src/db/schema'
import { eventRefOf } from '../../src/events/event-url'
import { linkHostOf } from '../../src/links/gather'
import { deckHtml } from './deck-html'
import {
  COMMUNITIES,
  EVENTS,
  OUTSIDE_TALKS,
  type EventName,
} from './gatherings'
import { AUTHOR, idOf, PEOPLE, type Handle } from './people'
import { SLIDES, type SampleSlide } from './slides'
import { ARTICLES, CITATIONS, FOLLOWS, NOTES } from './words'

/** A statement and what it binds. */
export type Query = Readonly<{ sql: string; params: readonly unknown[] }>
export type TextFile = Readonly<{ key: string; type: string; text: string }>

const DAY = 24
const emailOf = (handle: string) => `${handle}@people.example`
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex')

/** The same words have the same ID in every build, so what is kept by an ID is kept. */
function uuidOf(text: string) {
  const hash = hashOf(text)
  return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`
}

const eventOf = (name: EventName) => {
  const { url, name: title } = EVENTS[name]
  return { ...eventRefOf(url)!, written: url, title }
}

function versionOf(slide: SampleSlide) {
  const html = deckHtml({ lang: 'ja', ...slide })
  const id = uuidOf(`version ${slide.slug} ${html}`)
  return { id, html, key: `${id}/0/${uuidOf(`file ${html}`)}` }
}

/** The sample as rows, and the files they name. `now` is in seconds. */
export function sampleRows({
  now,
  origin,
}: Readonly<{ now: number; origin: string }>): {
  queries: readonly Query[]
  files: readonly TextFile[]
} {
  // Nothing is asked of a database: the statements are only written.
  const db = drizzle({} as D1Database)
  const ago = (hours: number) => now - Math.round(hours * 3600)
  const since = ago(400 * DAY)
  const made = SLIDES.map((slide) => ({
    slide,
    deck: uuidOf(`deck ${slide.slug}`),
    version: versionOf(slide),
    at: ago(slide.hours ?? 1),
  }))
  const madeOf = (slug: string) =>
    made.find(({ slide }) => slide.slug === slug)!
  const links = made.flatMap(({ slide, deck, at }) =>
    (slide.events ?? []).map((name, index) => ({
      event: eventOf(name),
      deck,
      at,
      position: index + 1,
    })),
  )
  const notice = (
    actor: Handle,
    hours: number,
    rest:
      | { kind: 'followed' }
      | { kind: 'cited'; deck_id: string; target_deck_id: string },
  ) => ({
    id: uuidOf(`notice ${actor} ${rest.kind}`).replaceAll('-', ''),
    recipient_user_id: AUTHOR.id,
    actor_user_id: idOf(actor),
    created_at: ago(hours),
    ...rest,
  })

  const queries = [
    db.insert(authUser).values(
      PEOPLE.map(({ id, handle }) => ({
        id,
        name: '',
        email: emailOf(handle),
        emailVerified: true,
        createdAt: new Date(since * 1000),
        updatedAt: new Date(since * 1000),
      })),
    ),
    db.insert(invitedEmails).values(
      PEOPLE.map(({ handle }) => ({
        email: emailOf(handle),
        invited_at: since,
        invited_by: OPEN_SIGNUP_INVITER,
      })),
    ),
    db.insert(accounts).values(
      PEOPLE.map(({ id, handle }) => ({
        user_id: id,
        handle,
        created_at: since,
        terms_accepted_at: since,
      })),
    ),
    db.insert(profiles).values(
      PEOPLE.map(({ id, name, bio, location }) => ({
        user_id: id,
        name,
        bio,
        location,
        use_gravatar: 0,
      })),
    ),
    db.insert(profilePictures).values(
      PEOPLE.filter(({ face }) => face).map(({ id }) => ({
        user_id: id,
        uploaded_at: since * 1000,
      })),
    ),
    db.insert(decks).values(
      made.map(({ slide, deck, at }) => ({
        id: deck,
        owner_user_id: idOf(slide.by),
        created_at: at,
        slug: slide.slug,
        colours: slide.colour ?? null,
      })),
    ),
    db.insert(deployments).values(
      made.map(({ slide, deck, version, at }) => ({
        id: version.id,
        idempotency_key: `sample:${slide.slug}`,
        inventory_digest: hashOf(version.html),
        state: 'ready' as const,
        total_bytes: Buffer.byteLength(version.html),
        token_hash: hashOf(`no token ${slide.slug}`),
        created_at: at,
        expires_at: at,
        credential_expires_at: at,
        ready_at: at,
        deck_id: deck,
        title: slide.title,
        description: slide.line,
        original_title: slide.title,
        original_description: slide.line,
        source: 'browser' as const,
      })),
    ),
    db.insert(uploadFiles).values(
      made.map(({ version }) => ({
        deployment_id: version.id,
        id: '0',
        path: 'index.html',
        size: Buffer.byteLength(version.html),
        sha256: hashOf(version.html),
        media_type: 'text/html; charset=utf-8',
        object_key: version.key,
      })),
    ),
    ...made
      .filter(({ slide }) => slide.hours !== null)
      .map(({ deck, version, at }) => ({
        toSQL: () => ({
          sql: 'UPDATE decks SET public_deployment_id = ?, first_published_at = ?, revision = 1 WHERE id = ?',
          params: [version.id, at, deck],
        }),
      })),
    db.insert(communities).values(
      COMMUNITIES.map(({ id, name, description, color }) => ({
        id,
        name,
        description,
        color,
        created_at: since,
      })),
    ),
    db.insert(handles).values(
      COMMUNITIES.map(({ id, handle }) => ({
        handle,
        owner_kind: 'community' as const,
        owner_id: String(id),
        created_at: since,
      })),
    ),
    db.insert(communityAdmins).values(
      COMMUNITIES.flatMap(({ id, admins }) =>
        admins.map((handle) => ({
          community_id: id,
          user_id: idOf(handle),
          added_at: since,
        })),
      ),
    ),
    db.insert(communityLinks).values(
      COMMUNITIES.map(({ id, page }) => ({
        community_id: id,
        url: page,
        kind: 'connpass' as const,
        host: linkHostOf(page),
        created_at: since,
      })),
    ),
    db.insert(communityFollows).values(
      COMMUNITIES.flatMap(({ id, followers }) =>
        followers.map((handle) => ({
          community_id: id,
          user_id: idOf(handle),
          created_at: since,
        })),
      ),
    ),
    db.insert(events).values(
      (Object.keys(EVENTS) as EventName[]).map((name) => {
        const { key, service, ref, host, url, title } = eventOf(name)
        return { key, service, ref, host, url, name: title, created_at: since }
      }),
    ),
    db.insert(relatedLinks).values(
      links.map(({ event, deck, at, position }) => ({
        id: uuidOf(`link ${deck} ${event.key}`),
        deck_id: deck,
        kind: 'other' as const,
        url: event.written,
        title: event.title,
        position,
        created_at: at,
        normalized_url: event.key,
        sanitized_url: event.written,
        gather_key: event.key,
        link_host: event.linkHost,
      })),
    ),
    db.insert(externalTalks).values(
      OUTSIDE_TALKS.map(({ event, url, title, presenter }) => ({
        community_id: 1,
        gather_key: eventOf(event).key,
        meeting_url: eventOf(event).written,
        url,
        normalized_url: url,
        title,
        presenter,
        added_by: AUTHOR.id,
        created_at: ago(2),
      })),
    ),
    db.insert(articles).values(
      ARTICLES.map(({ slug, body }) => ({
        deck_id: madeOf(slug).deck,
        body: body(origin),
        status: 'published' as const,
        created_at: madeOf(slug).at,
        updated_at: madeOf(slug).at,
        first_published_at: madeOf(slug).at,
      })),
    ),
    db.insert(citations).values(
      CITATIONS.map(({ from, to, page }) => ({
        deployment_id: madeOf(from).version.id,
        target_handle: madeOf(to).slide.by,
        target_slug: to,
        target_page: page,
      })),
    ),
    db.insert(follows).values(
      FOLLOWS.map(([who, whom]) => ({
        follower_user_id: idOf(who),
        followee_user_id: idOf(whom),
        created_at: since,
      })),
    ),
    db.insert(stickyNotes).values(
      NOTES.map(([slug, page, color, hours, note]) => ({
        id: uuidOf(`note ${slug} ${page}`),
        user_id: AUTHOR.id,
        target_kind: 'deck' as const,
        deck_id: madeOf(slug).deck,
        page,
        note,
        color,
        slide_title: madeOf(slug).slide.title,
        author_handle: madeOf(slug).slide.by,
        slide_slug: slug,
        created_at: ago(hours),
        updated_at: ago(hours),
      })),
    ),
    db.insert(notifications).values([
      notice('nagi', 4, {
        kind: 'cited',
        deck_id: madeOf('quoting').deck,
        target_deck_id: madeOf('first-talk').deck,
      }),
      notice('rin', 26, { kind: 'followed' }),
    ]),
  ].map((query) => query.toSQL())

  return {
    queries,
    files: made.map(({ version }) => ({
      key: version.key,
      type: 'text/html; charset=utf-8',
      text: version.html,
    })),
  }
}
