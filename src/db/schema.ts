import { sql } from 'drizzle-orm'
import { createSelectSchema } from 'drizzle-zod'
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { NOTIFICATION_KINDS } from '../notifications/notification'
import { EVENT_SERVICES } from '../events/event-url'
import { COMMUNITY_LINK_KINDS } from '../communities/link-rules'
import { STICKY_COLORS } from '../sticky-notes/note-rules'
import { FEED_FAILURES } from '../feeds/feed-answer'

/** A singleton advanced by the triggers in migration 0080. */
export const publicHomeGeneration = sqliteTable(
  'public_home_generation',
  {
    id: integer().primaryKey(),
    sequence: integer().notNull(),
    token: text().notNull(),
  },
  (table) => [
    check('public_home_singleton', sql`${table.id} = 1`),
    check('public_home_sequence', sql`${table.sequence} >= 0`),
    check('public_home_token', sql`length(${table.token}) = 32`),
  ],
)

export const decks = sqliteTable(
  'decks',
  {
    manual_title: text(),
    manual_description: text(),
    id: text().primaryKey(),
    /**
     * The name the author chose, the last part of /@handle/slug. Nullable only
     * because SQLite cannot add NOT NULL to a column without a default; see
     * migrations/0022. Every write passes a slug. Code that
     * reads it parses it with deckSlugSchema, which requires a string.
     */
    slug: text(),
    owner_user_id: text().notNull(),
    created_at: integer().notNull(),
    paused_at: integer(),
    first_published_at: integer(),
    public_deployment_id: text().references(
      (): AnySQLiteColumn => deployments.id,
    ),
    resume_deployment_id: text().references(
      (): AnySQLiteColumn => deployments.id,
    ),
    revision: integer().notNull().default(0),
    change_id: text(),
    deleted_at: integer(),
    // An operator's takedown; see src/publication/takedown.ts.
    hidden_at: integer(),
    hidden_reason: text(),
    hidden_by: text(),
    // The colour its author chose; read with chosenColoursSchema.
    colours: text(),
  },
  (table) => [
    index('decks_first_published_at').on(table.first_published_at),
    check(
      'deck_hidden_reason',
      sql`${table.hidden_reason} IS NULL OR length(${table.hidden_reason}) BETWEEN 1 AND 500`,
    ),
    check(
      'deck_hidden_by',
      sql`${table.hidden_by} IS NULL OR length(${table.hidden_by}) BETWEEN 1 AND 320`,
    ),
    check('deck_revision', sql`${table.revision} >= 0`),
    check(
      'deck_public_not_paused',
      sql`${table.public_deployment_id} IS NULL OR ${table.paused_at} IS NULL`,
    ),
    check(
      'deck_resume_when_paused',
      sql`${table.resume_deployment_id} IS NULL OR ${table.paused_at} IS NOT NULL`,
    ),
    check(
      'deck_deleted_unpointed',
      sql`${table.deleted_at} IS NULL OR (${table.public_deployment_id} IS NULL AND ${table.resume_deployment_id} IS NULL)`,
    ),
    index('decks_deleted_at').on(table.deleted_at),
    uniqueIndex('decks_owner_slug').on(table.owner_user_id, table.slug),
  ],
)

export const externalSlides = sqliteTable(
  'external_slides',
  {
    deck_id: text()
      .primaryKey()
      .notNull()
      .references(() => decks.id, { onDelete: 'cascade' }),
    source_url: text().notNull(),
    normalized_url: text().notNull(),
    title: text().notNull(),
    /** What the external page said; see migrations/0084. */
    original_title: text(),
    original_description: text(),
    cover_image_url: text(),
    cover_expires_at: integer(),
    frame_refusal: text({ enum: ['x-frame-options', 'frame-ancestors'] }),
    published_at: integer(),
    released_at: integer(),
  },
  (table) => [
    uniqueIndex('external_slides_claim')
      .on(table.normalized_url)
      .where(sql`${table.released_at} IS NULL`),
    check(
      'external_slide_frame_refusal',
      sql`${table.frame_refusal} IN ('x-frame-options', 'frame-ancestors')`,
    ),
  ],
)

export const authorshipDisputes = sqliteTable(
  'authorship_disputes',
  {
    id: text().primaryKey().notNull(),
    deck_id: text()
      .notNull()
      .references(() => externalSlides.deck_id, { onDelete: 'cascade' }),
    claimant_user_id: text()
      .notNull()
      .references((): AnySQLiteColumn => accounts.user_id, {
        onDelete: 'cascade',
      }),
    verification_code: text().notNull().unique(),
    created_at: integer().notNull(),
    status: text({ enum: ['pending', 'accepted', 'rejected'] })
      .notNull()
      .default('pending'),
    /** When the claimant asked the operator to check; null while only issued. */
    requested_at: integer(),
    /** When the claimant last had the source page read. */
    checked_at: integer(),
  },
  (table) => [
    index('authorship_disputes_checked').on(
      table.claimant_user_id,
      table.checked_at,
    ),
    check(
      'authorship_dispute_status',
      sql`${table.status} IN ('pending','accepted','rejected')`,
    ),
    unique().on(table.deck_id, table.claimant_user_id),
  ],
)

export const suspensions = sqliteTable('suspensions', {
  user_id: text().primaryKey(),
  reason: text().notNull(),
  suspended_at: integer().notNull(),
  suspended_by: text().notNull(),
})

export const suspensionRowSchema = createSelectSchema(suspensions)

export const mutes = sqliteTable(
  'mutes',
  {
    muter_user_id: text().notNull(),
    muted_user_id: text().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.muter_user_id, table.muted_user_id] }),
    check(
      'mute_other_user',
      sql`${table.muter_user_id} <> ${table.muted_user_id}`,
    ),
  ],
)

/**
 * A reader's private sticky note on a slide (docs/features/f48-sticky-notes.md).
 * `user_id` and `deck_id` are not foreign keys: deleting a deck or an author
 * keeps the reader's note, with the title, handle and slug it had when stuck.
 */
export const stickyNotes = sqliteTable(
  'sticky_notes',
  {
    id: text().primaryKey(),
    user_id: text().notNull(),
    target_kind: text({ enum: ['deck', 'external'] }).notNull(),
    deck_id: text(),
    /** The normalized URL of an external slide. */
    external_url: text(),
    /** Counted from 1; null when the note names no page. */
    page: integer(),
    note: text().notNull(),
    color: text({ enum: STICKY_COLORS }).notNull(),
    slide_title: text().notNull(),
    author_handle: text().notNull(),
    slide_slug: text(),
    created_at: integer().notNull(),
    updated_at: integer().notNull(),
    /** When its owner drew the marker over it (F48-AC161), null without one. */
    marked_at: integer(),
  },
  (table) => [
    check(
      'sticky_note_color',
      sql`${table.color} IN ('red','orange','yellow','green','navy')`,
    ),
    check(
      'sticky_note_page',
      sql`${table.page} IS NULL OR ${table.page} BETWEEN 1 AND 9999`,
    ),
    check(
      'sticky_note_target',
      sql`(${table.target_kind} = 'deck' AND ${table.deck_id} IS NOT NULL AND ${table.slide_slug} IS NOT NULL AND ${table.external_url} IS NULL)
        OR (${table.target_kind} = 'external' AND ${table.external_url} IS NOT NULL AND ${table.deck_id} IS NULL AND ${table.slide_slug} IS NULL AND ${table.page} IS NULL)`,
    ),
    index('sticky_notes_deck').on(table.user_id, table.deck_id),
    uniqueIndex('sticky_notes_one_per_deck_page')
      .on(table.user_id, table.deck_id, sql`ifnull(${table.page}, 0)`)
      .where(sql`${table.target_kind} = 'deck'`),
    uniqueIndex('sticky_notes_one_per_external')
      .on(table.user_id, table.external_url)
      .where(sql`${table.target_kind} = 'external'`),
    index('sticky_notes_recent').on(
      table.user_id,
      sql`${table.updated_at} DESC`,
    ),
  ],
)

/** One person's block of another (docs/dev/f32-block.md). */
export const blocks = sqliteTable(
  'blocks',
  {
    blocker_user_id: text().notNull(),
    blocked_user_id: text().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.blocker_user_id, table.blocked_user_id] }),
    check(
      'block_other_user',
      sql`${table.blocker_user_id} <> ${table.blocked_user_id}`,
    ),
    index('blocks_blocked').on(table.blocked_user_id),
  ],
)

export const follows = sqliteTable(
  'follows',
  {
    follower_user_id: text().notNull(),
    followee_user_id: text().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.follower_user_id, table.followee_user_id] }),
    check(
      'follow_other_user',
      sql`${table.follower_user_id} <> ${table.followee_user_id}`,
    ),
    index('follows_followee').on(table.followee_user_id),
  ],
)

export const notifications = sqliteTable(
  'notifications',
  {
    id: text().primaryKey(),
    recipient_user_id: text().notNull(),
    kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
    actor_user_id: text().notNull(),
    deck_id: text(),
    target_deck_id: text(),
    /** The community a slide is shown under; only for community_published. */
    community_id: integer().references(() => communities.id),
    created_at: integer().notNull(),
    read_at: integer(),
  },
  (table) => [
    check(
      'notification_shape',
      sql`(${table.kind} = 'cited' AND ${table.deck_id} IS NOT NULL AND ${table.target_deck_id} IS NOT NULL AND ${table.community_id} IS NULL)
        OR (${table.kind} = 'followee_published' AND ${table.deck_id} IS NOT NULL AND ${table.target_deck_id} IS NULL AND ${table.community_id} IS NULL)
        OR (${table.kind} = 'followed' AND ${table.deck_id} IS NULL AND ${table.target_deck_id} IS NULL AND ${table.community_id} IS NULL)
        OR (${table.kind} = 'community_published' AND ${table.deck_id} IS NOT NULL AND ${table.target_deck_id} IS NULL AND ${table.community_id} IS NOT NULL)`,
    ),
    check(
      'notification_other_user',
      sql`${table.recipient_user_id} <> ${table.actor_user_id}`,
    ),
    uniqueIndex('notifications_once').on(
      table.recipient_user_id,
      table.kind,
      table.actor_user_id,
      sql`coalesce(${table.deck_id}, '')`,
      sql`coalesce(${table.target_deck_id}, '')`,
    ),
    index('notifications_recipient').on(
      table.recipient_user_id,
      table.created_at,
    ),
    uniqueIndex('notifications_deck_once')
      .on(table.recipient_user_id, table.deck_id)
      .where(
        sql`${table.kind} IN ('followee_published', 'community_published')`,
      ),
    index('notifications_community')
      .on(table.community_id)
      .where(sql`${table.community_id} IS NOT NULL`),
  ],
)

export const notificationOptOuts = sqliteTable(
  'notification_opt_outs',
  {
    user_id: text().notNull(),
    kind: text({ enum: NOTIFICATION_KINDS }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.kind] })],
)

export const translationOptOuts = sqliteTable('translation_opt_outs', {
  user_id: text().primaryKey(),
  created_at: integer().notNull(),
})

export const reports = sqliteTable(
  'reports',
  {
    id: text().primaryKey(),
    deck_id: text()
      .notNull()
      .references(() => decks.id),
    deployment_id: text().notNull(),
    share_path: text().notNull(),
    reason: text({ enum: ['nuisance', 'rights', 'other'] }).notNull(),
    note: text().notNull(),
    reporter_user_id: text(),
    created_at: integer().notNull(),
    updated_at: integer().notNull(),
  },
  (table) => [
    check(
      'report_reason',
      sql`${table.reason} IN ('nuisance', 'rights', 'other')`,
    ),
    uniqueIndex('reports_deck_reporter').on(
      table.deck_id,
      table.reporter_user_id,
    ),
  ],
)

export const externalTalkReports = sqliteTable(
  'external_talk_reports',
  {
    talk_id: integer()
      .notNull()
      .references(() => externalTalks.id, { onDelete: 'cascade' }),
    reporter_user_id: text().notNull(),
    reason: text({ enum: ['nuisance', 'rights', 'other'] }).notNull(),
    note: text().notNull(),
    updated_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.talk_id, table.reporter_user_id] }),
    check(
      'external_report_reason',
      sql`${table.reason} IN ('nuisance', 'rights', 'other')`,
    ),
  ],
)

/** Where a version can be sent from: a browser, or an agent through MCP. */
export const UPLOAD_SOURCES = ['browser', 'mcp'] as const
export type UploadSource = (typeof UPLOAD_SOURCES)[number]

export const deployments = sqliteTable(
  'deployments',
  {
    id: text().primaryKey(),
    idempotency_key: text().notNull().unique(),
    inventory_digest: text().notNull(),
    state: text({
      enum: ['uploading', 'ready', 'failed', 'expired'],
    }).notNull(),
    total_bytes: integer().notNull(),
    token_hash: text().notNull(),
    created_at: integer().notNull(),
    expires_at: integer().notNull(),
    credential_expires_at: integer().notNull(),
    lease_id: text(),
    lease_until: integer(),
    ready_at: integer(),
    failure_reason: text(),
    swept_at: integer(),
    sweep_after: integer(),
    deck_id: text().references(() => decks.id),
    /** The entry's <title>; see migrations/0011. */
    title: text(),
    /** The entry's <meta name="description">; see migrations/0016. */
    description: text(),
    /** What the entry's HTML said for title and description; see migrations/0084. */
    original_title: text(),
    original_description: text(),
    /** The file the entry names in og:image; see migrations/0017. */
    cover_path: text(),
    /**
     * Where the version was sent from. The database has a default only
     * because SQLite needs one to add the column; see migrations/0029. Every
     * insert passes a value.
     */
    source: text({ enum: UPLOAD_SOURCES }).notNull(),
  },
  (table) => [
    check(
      'deployment_state',
      sql`${table.state} IN ('uploading', 'ready', 'failed', 'expired')`,
    ),
    check(
      'deployment_failure_reason',
      sql`(${table.state} = 'failed') = (${table.failure_reason} IS NOT NULL)`,
    ),
    index('deployments_unswept').on(table.swept_at, table.state),
    index('deployments_deck_created').on(table.deck_id, table.created_at),
    index('deployments_ready_at').on(table.ready_at),
    check(
      'deployment_title',
      sql`${table.title} IS NULL OR length(${table.title}) BETWEEN 1 AND 200`,
    ),
    check(
      'deployment_description',
      sql`${table.description} IS NULL OR length(${table.description}) BETWEEN 1 AND 300`,
    ),
    check(
      'deployment_cover_path',
      sql`${table.cover_path} IS NULL OR length(${table.cover_path}) BETWEEN 1 AND 300`,
    ),
    check('deployment_source', sql`${table.source} IN ('browser', 'mcp')`),
    check(
      'deployment_ready_at',
      sql`(${table.state} = 'ready') = (${table.ready_at} IS NOT NULL)`,
    ),
  ],
)

export const uploadFiles = sqliteTable(
  'upload_files',
  {
    deployment_id: text()
      .notNull()
      .references(() => deployments.id),
    id: text().notNull(),
    path: text().notNull(),
    size: integer().notNull(),
    sha256: text().notNull(),
    media_type: text().notNull(),
    object_key: text(),
  },
  (table) => [
    primaryKey({ columns: [table.deployment_id, table.id] }),
    unique().on(table.deployment_id, table.path),
  ],
)

export type Deployment = typeof deployments.$inferSelect
export const deploymentRowSchema = createSelectSchema(deployments)
export const uploadFileRowSchema = createSelectSchema(uploadFiles)

export type Deck = typeof decks.$inferSelect
export const deckRowSchema = createSelectSchema(decks)

export const previewLaunches = sqliteTable(
  'preview_launches',
  {
    token_hash: text().primaryKey(),
    deployment_id: text()
      .notNull()
      .references(() => deployments.id),
    owner_user_id: text().notNull(),
    created_at: integer().notNull(),
    expires_at: integer().notNull(),
    consumed_at: integer(),
    session_hash: text(),
  },
  (table) => [
    check(
      'preview_launch_expiry',
      sql`${table.expires_at} > ${table.created_at}`,
    ),
    check(
      'preview_launch_consumed',
      sql`(${table.consumed_at} IS NULL) = (${table.session_hash} IS NULL)`,
    ),
    index('preview_launches_expires_at').on(table.expires_at),
    index('preview_launches_deployment').on(table.deployment_id),
  ],
)

export const contentSessions = sqliteTable(
  'content_sessions',
  {
    token_hash: text().primaryKey(),
    deployment_id: text()
      .notNull()
      .references(() => deployments.id),
    owner_user_id: text().notNull(),
    created_at: integer().notNull(),
    expires_at: integer().notNull(),
    hard_expires_at: integer().notNull(),
  },
  (table) => [
    check(
      'content_session_expiry',
      sql`${table.expires_at} > ${table.created_at} AND ${table.expires_at} <= ${table.hard_expires_at}`,
    ),
    index('content_sessions_deployment').on(table.deployment_id),
    index('content_sessions_expires_at').on(table.expires_at),
  ],
)

export const purgedPrefixes = sqliteTable(
  'purged_prefixes',
  {
    deployment_id: text().primaryKey(),
    purged_at: integer().notNull(),
    sweep_after: integer().notNull(),
  },
  (table) => [index('purged_prefixes_sweep_after').on(table.sweep_after)],
)

/** The handle naming an owner in share URLs; see migrations/0010. */
export const accounts = sqliteTable(
  'accounts',
  {
    user_id: text().primaryKey(),
    handle: text().notNull().unique(),
    created_at: integer().notNull(),
    /** When they agreed to the terms; see migrations/0044. */
    terms_accepted_at: integer(),
  },
  (table) => [
    check(
      'account_handle',
      sql`length(${table.handle}) BETWEEN 1 AND 39 AND ${table.handle} NOT GLOB '*[^a-z0-9-]*' AND ${table.handle} NOT GLOB '-*'`,
    ),
  ],
)

/** Who can hold a handle: a person or a community; see migrations/0053. */
export const HANDLE_OWNER_KINDS = ['person', 'community'] as const

/**
 * Every handle in use and who holds it, shared by people and communities;
 * see migrations/0053. The primary key keeps a handle to one owner.
 */
export const handles = sqliteTable(
  'handles',
  {
    handle: text().primaryKey(),
    owner_kind: text({ enum: HANDLE_OWNER_KINDS }).notNull(),
    owner_id: text().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    check(
      'handle_spelling',
      sql`length(${table.handle}) BETWEEN 1 AND 39 AND ${table.handle} NOT GLOB '*[^a-z0-9-]*' AND ${table.handle} NOT GLOB '-*'`,
    ),
    uniqueIndex('handles_owner').on(table.owner_kind, table.owner_id),
  ],
)

/**
 * A handle someone let go of, and when; nobody takes it for a while. After
 * an operator's change it names the owner the old URL moves to; see
 * migrations/0053.
 */
export const releasedHandles = sqliteTable(
  'released_handles',
  {
    handle: text().primaryKey(),
    released_at: integer().notNull(),
    moved_to_kind: text({ enum: HANDLE_OWNER_KINDS }),
    moved_to_id: text(),
  },
  (table) => [
    check(
      'released_handle_move',
      sql`(${table.moved_to_kind} IS NULL) = (${table.moved_to_id} IS NULL)`,
    ),
  ],
)

/** What an author wrote about themselves; see migrations/0037. */
export const profiles = sqliteTable('profiles', {
  user_id: text().primaryKey(),
  name: text().notNull(),
  bio: text(),
  location: text(),
  website: text(),
  /** 1 shows the Gravatar picture when no picture was uploaded; see 0042. */
  use_gravatar: integer().notNull().default(1),
  /** When Gravatar was last asked for the picture, in seconds; see 0048. */
  gravatar_at: integer(),
  /** Whether it had a picture then: 1 or 0, or null while that is not known. */
  gravatar_found: integer(),
})

/** Up to three links an author wrote, in their order; see migrations/0042. */
export const profileLinks = sqliteTable(
  'profile_links',
  {
    user_id: text().notNull(),
    position: integer().notNull(),
    url: text().notNull(),
  },
  (table) => [primaryKey({ columns: [table.user_id, table.position] })],
)

/** That an author uploaded a picture, kept in R2; see migrations/0043. */
export const profilePictures = sqliteTable('profile_pictures', {
  user_id: text().primaryKey(),
  /** In milliseconds since 0048 (seconds before); the picture's version. */
  uploaded_at: integer().notNull(),
})

/** Each time the operator took an uploaded picture down; see 0043. */
export const pictureRemovals = sqliteTable('picture_removals', {
  id: integer().primaryKey({ autoIncrement: true }),
  user_id: text().notNull(),
  removed_by: text().notNull(),
  reason: text().notNull(),
  removed_at: integer().notNull(),
})

/** The people the operator invited, by address; see migrations/0036. */
export const invitedEmails = sqliteTable('invited_emails', {
  email: text().primaryKey(),
  invited_at: integer().notNull(),
  invited_by: text().notNull(),
})

/** Mail written, not sent, where no real mail service is set up. */
export const mailOutbox = sqliteTable('mail_outbox', {
  id: text().primaryKey(),
  to_address: text().notNull(),
  subject: text().notNull(),
  body: text().notNull(),
  created_at: integer().notNull(),
})

/**
 * Each press of the operator's "stop new sign-ups" or "resume"; the newest
 * row is the state now, and none means sign-up is not stopped. See
 * migrations/0066.
 */
export const signupPauseEvents = sqliteTable('signup_pause_events', {
  id: integer().primaryKey({ autoIncrement: true }),
  paused: integer({ mode: 'boolean' }).notNull(),
  changed_at: integer().notNull(),
  changed_by: text().notNull(),
})

/** Login codes asked for, as hashes, so the limits can count them. */
export const loginCodeRequests = sqliteTable('login_code_requests', {
  id: text().primaryKey(),
  kind: text({ enum: ['send', 'attempt'] }).notNull(),
  address_hash: text().notNull(),
  source_hash: text().notNull(),
  requested_at: integer().notNull(),
})

/** Links from a deployment's HTML to share URLs; see migrations/0013. */
export const citations = sqliteTable(
  'citations',
  {
    deployment_id: text()
      .notNull()
      .references(() => deployments.id),
    target_handle: text().notNull(),
    target_slug: text().notNull(),
    /** The cited page, or 0 for the whole deck. */
    target_page: integer().notNull().default(0),
  },
  (table) => [
    primaryKey({
      columns: [
        table.deployment_id,
        table.target_handle,
        table.target_slug,
        table.target_page,
      ],
    }),
    check('citation_page', sql`${table.target_page} BETWEEN 0 AND 9999`),
    index('citations_target').on(table.target_handle, table.target_slug),
  ],
)

/**
 * A link the author attached to one deck; see migrations/0039 and
 * docs/dev/f27-related-links.md. It belongs to the deck, not to a version.
 */
export const relatedLinks = sqliteTable(
  'related_links',
  {
    id: text().primaryKey(),
    deck_id: text()
      .notNull()
      .references(() => decks.id),
    kind: text({ enum: ['video', 'article', 'other'] }).notNull(),
    /** The address as the author added it, kept as a record; never shown. */
    url: text().notNull(),
    /**
     * The form the link is compared in (normalizedUrlOf), to tell that the
     * deck has it already. Null only on a row a Worker before migration 0051
     * added.
     */
    normalized_url: text(),
    /**
     * The address the link leads to and is shown as (sanitizedUrlOf). Null
     * only on a row a Worker before migration 0052 added.
     */
    sanitized_url: text(),
    /**
     * The key links are gathered by on one page (gatherKeyOf, F45). Null only
     * on a row a Worker before migration 0071 added: it is gathered with no
     * other link.
     */
    gather_key: text(),
    /**
     * The host name the address was written with (linkHostOf). Null only on
     * a row a Worker before migration 0071 added.
     */
    link_host: text(),
    /**
     * The GitHub repository the address names (githubRepoUrlOf), or null.
     * Null also on a row a Worker before migration 0089 added.
     */
    repo_url: text(),
    /** Null when none was typed: the link shows its site name. */
    title: text(),
    /** Grows with every link added and is never reused: the order of adding. */
    position: integer().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    check(
      'related_link_kind',
      sql`${table.kind} IN ('video', 'article', 'other')`,
    ),
    check(
      'related_link_title',
      sql`${table.title} IS NULL OR length(${table.title}) BETWEEN 1 AND 100`,
    ),
    uniqueIndex('related_links_order').on(table.deck_id, table.position),
    index('related_links_gather_key').on(table.gather_key),
    index('related_links_link_host').on(table.link_host),
    index('related_links_repo_url').on(table.repo_url),
  ],
)

/**
 * An event slides were given as talks of, known only by the address of its
 * related links; see migrations/0054 and docs/dev/f29-event-talks.md.
 */
export const events = sqliteTable(
  'events',
  {
    /** The number in /events/:id. */
    id: integer().primaryKey({ autoIncrement: true }),
    key: text().notNull().unique(),
    service: text({ enum: EVENT_SERVICES }).notNull(),
    ref: text().notNull(),
    host: text().notNull(),
    url: text().notNull(),
    /** The first title a link was saved with, or an operator's; null shows the service and number. */
    name: text(),
    named_by: text(),
    named_at: integer(),
    created_at: integer().notNull(),
  },
  (table) => [
    check(
      'event_named',
      sql`(${table.named_by} IS NULL) = (${table.named_at} IS NULL)`,
    ),
    check(
      'event_named_has_name',
      sql`${table.named_by} IS NULL OR ${table.name} IS NOT NULL`,
    ),
  ],
)

/**
 * Which event a related link is a talk of. A link with a row here is of the
 * kind "event", whatever related_links.kind says; see migrations/0054.
 */
export const relatedLinkEvents = sqliteTable(
  'related_link_events',
  {
    link_id: text()
      .primaryKey()
      .references(() => relatedLinks.id),
    event_id: integer()
      .notNull()
      .references(() => events.id),
    /** The host the link's address was written with: its group, on connpass. */
    host: text().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    index('related_link_events_event').on(table.event_id),
    // A community finds its events by these hosts; see migrations/0056.
    index('related_link_events_host').on(table.host),
  ],
)

/**
 * The article under a deck, in Markdown; see migrations/0040. It belongs to
 * the deck, so a new version keeps it.
 */
export const articles = sqliteTable(
  'articles',
  {
    deck_id: text()
      .primaryKey()
      .references(() => decks.id),
    body: text().notNull(),
    /** The edit of a published article, which readers do not see; see migrations/0046. */
    draft_body: text(),
    /** Grows with every write, to find a save made from an old screen. */
    revision: integer().notNull().default(0),
    status: text({ enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    created_at: integer().notNull(),
    updated_at: integer().notNull(),
    /** Null as well for one published before migrations/0099. */
    first_published_at: integer(),
  },
  (table) => [
    check('article_body_length', sql`length(${table.body}) <= 50000`),
    check(
      'article_draft_body_length',
      sql`${table.draft_body} IS NULL OR length(${table.draft_body}) <= 50000`,
    ),
    check('article_revision', sql`${table.revision} >= 0`),
  ],
)

/**
 * Links a published article makes to share URLs, kept only while it is
 * published; see migrations/0041.
 */
export const articleCitations = sqliteTable(
  'article_citations',
  {
    deck_id: text()
      .notNull()
      .references(() => decks.id),
    target_handle: text().notNull(),
    target_slug: text().notNull(),
    /** The cited page, or 0 for the whole deck. */
    target_page: integer().notNull().default(0),
  },
  (table) => [
    primaryKey({
      columns: [
        table.deck_id,
        table.target_handle,
        table.target_slug,
        table.target_page,
      ],
    }),
    check(
      'article_citation_page',
      sql`${table.target_page} BETWEEN 0 AND 9999`,
    ),
    index('article_citations_target').on(
      table.target_handle,
      table.target_slug,
    ),
  ],
)

/**
 * An MCP client registered with the service's OAuth authorization server;
 * see migrations/0031 and docs/dev/f23-agent-upload.md.
 */
export const mcpClients = sqliteTable(
  'mcp_clients',
  {
    id: text().primaryKey(),
    name: text().notNull(),
    /** The redirect URIs the client registered, as a JSON array. */
    redirect_uris: text().notNull(),
    created_at: integer().notNull(),
    /** When a grant was last made or refreshed through it; null until one is. */
    used_at: integer(),
  },
  (table) => [index('mcp_clients_used').on(table.used_at, table.created_at)],
)
export const mcpClientRowSchema = createSelectSchema(mcpClients)

const mcpOwner = () =>
  text()
    .notNull()
    .references(() => accounts.user_id, { onDelete: 'cascade' })
const mcpClient = () =>
  text()
    .notNull()
    .references(() => mcpClients.id, { onDelete: 'cascade' })

/** An authorization code not yet exchanged; only its hash is kept. */
export const mcpCodes = sqliteTable(
  'mcp_codes',
  {
    code_hash: text().primaryKey(),
    client_id: mcpClient(),
    owner_user_id: mcpOwner(),
    redirect_uri: text().notNull(),
    code_challenge: text().notNull(),
    /** The live grant seen at consent, or null for an initial connection. */
    previous_grant_id: text(),
    /** The scope the author was shown and allowed; see migrations/0070. */
    scope: text().notNull().default('slides:upload'),
    expires_at: integer().notNull(),
  },
  (table) => [
    index('mcp_codes_client').on(table.client_id),
    index('mcp_codes_owner').on(table.owner_user_id),
  ],
)

/** One agent an author connected; only the hashes of its tokens are kept. */
export const mcpGrants = sqliteTable(
  'mcp_grants',
  {
    id: text().primaryKey(),
    client_id: mcpClient(),
    owner_user_id: mcpOwner(),
    access_token_hash: text().notNull().unique(),
    access_expires_at: integer().notNull(),
    refresh_token_hash: text().notNull().unique(),
    refresh_expires_at: integer().notNull(),
    /** What the connection may do, as scope words; see migrations/0070. */
    scope: text().notNull().default('slides:upload'),
    created_at: integer().notNull(),
    last_used_at: integer(),
  },
  (table) => [
    index('mcp_grants_client').on(table.client_id),
    uniqueIndex('mcp_grants_client_owner').on(
      table.client_id,
      table.owner_user_id,
    ),
    index('mcp_grants_owner').on(table.owner_user_id),
  ],
)

/**
 * A community: its handle is held in `handles`, never here; see
 * migrations/0056 and docs/dev/f30-communities.md.
 */
export const communities = sqliteTable(
  'communities',
  {
    /** Picked at random before the handle is taken. */
    id: integer().primaryKey(),
    name: text().notNull(),
    description: text().notNull().default(''),
    /** No longer read, but written, as it takes no null (issue #1656). */
    color: text()
      .notNull()
      .$defaultFn(() => 'navy'),
    /** The other links, a JSON array of up to three addresses. */
    sites: text().notNull().default('[]'),
    /** When the logo was put up, in milliseconds; null shows the initial. */
    logo_at: integer(),
    /** When the cover was put up, in milliseconds; null shows the pattern. */
    cover_at: integer(),
    created_at: integer().notNull(),
  },
  (table) => [
    check('community_id', sql`${table.id} > 0`),
    check('community_name', sql`length(${table.name}) BETWEEN 1 AND 50`),
    check('community_description', sql`length(${table.description}) <= 160`),
  ],
)

/** External slides curated for a community’s link page. */
export const externalTalks = sqliteTable(
  'external_talks',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    community_id: integer()
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    gather_key: text().notNull(),
    meeting_url: text().notNull(),
    url: text().notNull(),
    normalized_url: text().notNull(),
    title: text().notNull(),
    presenter: text().notNull(),
    player_url: text(),
    hidden_at: integer(),
    added_by: text().notNull(),
    created_at: integer().notNull(),
    cover_source_url: text(),
    cover_image_url: text(),
    cover_expires_at: integer(),
    presenter_post_url: text(),
    linked_deck_id: text().references(() => decks.id, { onDelete: 'cascade' }),
  },
  (table) => [
    uniqueIndex('external_talks_gather_url').on(
      table.gather_key,
      table.normalized_url,
    ),
    index('external_talks_community').on(table.community_id),
    index('external_talks_linked_deck').on(table.linked_deck_id),
  ],
)

/** The people who run a community; see migrations/0056. */
export const communityAdmins = sqliteTable(
  'community_admins',
  {
    community_id: integer()
      .notNull()
      .references(() => communities.id),
    user_id: text().notNull(),
    added_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.community_id, table.user_id] }),
    index('community_admins_user').on(table.user_id),
  ],
)

/** The people appointed to curate a community’s external slides. */
export const communityModerators = sqliteTable(
  'community_moderators',
  {
    community_id: integer()
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    user_id: text()
      .notNull()
      .references(() => accounts.user_id, { onDelete: 'cascade' }),
    added_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.community_id, table.user_id] }),
    index('community_moderators_user').on(table.user_id),
  ],
)

/**
 * A link a community gathers slides by; one link belongs to one community.
 * `host` is matched against the hosts of events' links; a Luma calendar has
 * none. See migrations/0056.
 */
export const communityLinks = sqliteTable(
  'community_links',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    community_id: integer()
      .notNull()
      .references(() => communities.id),
    url: text().notNull().unique(),
    kind: text({ enum: COMMUNITY_LINK_KINDS }).notNull(),
    host: text(),
    created_at: integer().notNull(),
  },
  (table) => [
    index('community_links_community').on(table.community_id),
    uniqueIndex('community_links_host')
      .on(table.host)
      .where(sql`${table.host} IS NOT NULL`),
    check(
      'community_link_host',
      sql`(${table.kind} = 'luma') = (${table.host} IS NULL)`,
    ),
  ],
)

/** A GitHub repository held by one community (migration 0089, F30-AC82). */
export const communityRepoLinks = sqliteTable(
  'community_repo_links',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    community_id: integer()
      .notNull()
      .references(() => communities.id),
    url: text().notNull().unique(),
    created_at: integer().notNull(),
  },
  (table) => [
    index('community_repo_links_community').on(table.community_id),
    check(
      'community_repo_link_url',
      sql`length(${table.url}) BETWEEN 1 AND 300 AND ${table.url} = lower(${table.url}) AND ${table.url} LIKE 'https://github.com/%/%'`,
    ),
  ],
)

/** The events a Luma calendar's feed lists, by key; see migrations/0056. */
export const communityFeedEvents = sqliteTable(
  'community_feed_events',
  {
    link_id: integer()
      .notNull()
      .references(() => communityLinks.id),
    event_key: text().notNull(),
    added_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.link_id, table.event_key] }),
    index('community_feed_events_key').on(table.event_key),
  ],
)

/** Who follows which community; see migrations/0058. */
export const communityFollows = sqliteTable(
  'community_follows',
  {
    user_id: text().notNull(),
    community_id: integer()
      .notNull()
      .references(() => communities.id),
    created_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.user_id, table.community_id] }),
    index('community_follows_community').on(
      table.community_id,
      table.created_at,
    ),
  ],
)

/** How each Luma calendar's feed is read; see migrations/0057. */
export const lumaFeeds = sqliteTable(
  'luma_feeds',
  {
    url: text().primaryKey().notNull(),
    read_at: integer(),
    not_before: integer().notNull().default(0),
    due_at: integer().notNull().default(0),
    retry_until: integer(),
    etag: text(),
    last_modified: text(),
    failures: integer().notNull().default(0),
    last_failure: text({ enum: FEED_FAILURES }),
    stopped_at: integer(),
  },
  (table) => [
    index('luma_feeds_due')
      .on(table.due_at)
      .where(sql`${table.stopped_at} IS NULL`),
    check(
      'luma_feed_stopped',
      sql`${table.stopped_at} IS NULL OR ${table.last_failure} IS NOT NULL`,
    ),
  ],
)

/**
 * A Luma event's id key with the name key of the same event, as a calendar's
 * feed lists both; see migrations/0061.
 */
export const lumaEventAliases = sqliteTable('luma_event_aliases', {
  alias_key: text().primaryKey().notNull(),
  event_key: text().notNull(),
  added_at: integer().notNull(),
})

/** The one gate of requests to Luma, in milliseconds; see migrations/0057. */
export const lumaFeedGate = sqliteTable('luma_feed_gate', {
  id: integer().primaryKey().notNull(),
  busy_until: integer().notNull(),
  next_start_at: integer().notNull(),
})

/**
 * The alerts the service raises, told at once or queued for the next-day
 * mail; see migrations/0062. No address, IP address or name is kept.
 */
export const alerts = sqliteTable(
  'alerts',
  {
    id: integer().primaryKey({ autoIncrement: true }).notNull(),
    kind: text().notNull(),
    urgency: text({ enum: ['immediate', 'next_day'] }).notNull(),
    count: integer().notNull(),
    link: text().notNull(),
    task: text(),
    phase: text({ enum: ['started', 'ended', 'overrun'] }),
    raised_at: integer().notNull(),
    state: text({
      enum: [
        'sending',
        'sent',
        'failed',
        'refused',
        'not_configured',
        'queued',
        'mailed',
      ],
    }).notNull(),
    mailed_at: integer(),
  },
  (table) => [
    index('alerts_kind_raised').on(table.kind, table.raised_at),
    index('alerts_raised').on(table.raised_at),
    index('alerts_queued')
      .on(table.id)
      .where(sql`${table.state} = 'queued'`),
  ],
)

/**
 * Things that happened, kept to be counted within a window before an alert
 * is raised; see migrations/0063. Only a kind and a time.
 */
export const alertSignals = sqliteTable(
  'alert_signals',
  {
    id: integer().primaryKey({ autoIncrement: true }).notNull(),
    kind: text().notNull(),
    at: integer().notNull(),
  },
  (table) => [index('alert_signals_kind_at').on(table.kind, table.at)],
)

/**
 * The objects the backup bucket holds, and for how long a copy whose source
 * is gone is kept; see migrations/0068 and docs/dev/backup.md.
 */
export const backupObjects = sqliteTable(
  'backup_objects',
  {
    key: text().primaryKey().notNull(),
    etag: text().notNull(),
    size: integer().notNull(),
    copied_at: integer().notNull(),
    gone_at: integer(),
  },
  (table) => [
    index('backup_objects_gone')
      .on(table.gone_at)
      .where(sql`${table.gone_at} IS NOT NULL`),
    index('backup_objects_copied').on(table.copied_at),
  ],
)

/** Where the daily copy has got to: one row, id 1; see migrations/0068. */
export const backupState = sqliteTable('backup_state', {
  id: integer().primaryKey().notNull(),
  pass_started_at: integer(),
  cursor: text(),
  last_pass_started_at: integer(),
  last_completed_at: integer(),
  progress_at: integer(),
  last_run_at: integer(),
  last_run_failed: integer().notNull().default(0),
  last_failed_at: integer(),
  told_at: integer(),
})

/**
 * The one planned maintenance, shown as a band over every page until its end
 * has passed; see migrations/0064. At most one row, whose id is 1.
 */
export const maintenanceNotice = sqliteTable('maintenance_notice', {
  id: integer().primaryKey().notNull(),
  starts_at: integer().notNull(),
  ends_at: integer().notNull(),
  reason: text({ enum: ['database', 'update', 'other'] }).notNull(),
  updated_at: integer().notNull(),
})

export const maintenanceNoticeRowSchema = createSelectSchema(maintenanceNotice)

/**
 * What was counted each day, copied from Analytics Engine once a day; see
 * migrations/0067. A day is copied in place of what it held. No address, IP
 * address, person's number or cookie is kept.
 */
export const metricDaily = sqliteTable(
  'metric_daily',
  {
    day: text().notNull(),
    event: text().notNull(),
    detail: text().notNull(),
    referrer: text().notNull(),
    lang: text({ enum: ['', 'ja', 'en'] }).notNull(),
    screen: text().notNull(),
    events: integer().notNull(),
    value_sum: real().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.day,
        table.event,
        table.detail,
        table.referrer,
        table.lang,
        table.screen,
      ],
    }),
  ],
)

/** The days copied into `metric_daily`, even those with no events. */
export const metricDays = sqliteTable('metric_days', {
  day: text().primaryKey().notNull(),
  copied_at: integer().notNull(),
  row_count: integer().notNull(),
  was_cut: integer().notNull(),
})

export const translationUsage = sqliteTable(
  'translation_usage',
  {
    id: integer().primaryKey({ autoIncrement: true }),
    owner_user_id: text().notNull(),
    chars: integer().notNull(),
    created_at: integer().notNull(),
  },
  (table) => [
    index('translation_usage_recent').on(table.created_at),
    index('translation_usage_owner').on(table.owner_user_id, table.created_at),
  ],
)

export const pageTranslations = sqliteTable(
  'page_translations',
  {
    /** Hash of the page's ordered source texts. */
    page_hash: text().notNull(),
    source_lang: text().notNull(),
    target_lang: text().notNull(),
    /** Version of the translation process. */
    version: text().notNull(),
    outcome: text({ enum: ['translated', 'untranslatable'] }).notNull(),
    /** JSON array of translated texts, or null for an untranslatable page. */
    texts: text(),
    created_at: integer().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.page_hash,
        table.source_lang,
        table.target_lang,
        table.version,
      ],
    }),
    check(
      'page_translation_texts',
      sql`(${table.outcome} = 'translated') = (${table.texts} IS NOT NULL)`,
    ),
  ],
)

/** Decks that have used a shared page translation (F50-AC259). */
export const deckTranslations = sqliteTable(
  'deck_translations',
  {
    deck_id: text().notNull(),
    page_hash: text().notNull(),
    source_lang: text().notNull(),
    target_lang: text().notNull(),
    version: text().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.deck_id,
        table.page_hash,
        table.source_lang,
        table.target_lang,
        table.version,
      ],
    }),
    index('deck_translations_key').on(
      table.page_hash,
      table.source_lang,
      table.target_lang,
      table.version,
      table.deck_id,
    ),
  ],
)

/**
 * The pages of public slides that each kept translation was asked for as (F50-AC288).
 * A row is of the version that is public. It is never changed, and goes when that
 * version is public no more.
 */
export const slideTranslations = sqliteTable(
  'slide_translations',
  {
    deployment_id: text().notNull(),
    page: integer().notNull(),
    page_hash: text().notNull(),
    source_lang: text().notNull(),
    target_lang: text().notNull(),
    version: text().notNull(),
    deck_id: text().notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.deployment_id,
        table.page,
        table.page_hash,
        table.source_lang,
        table.target_lang,
        table.version,
      ],
    }),
    index('slide_translations_deck').on(table.deck_id),
  ],
)

/**
 * Names of gatherings and communities, and what communities say of themselves, as
 * readers of another language are shown them (F50-AC306, F50-AC309), by the words.
 */
export const translatedWords = sqliteTable(
  'translated_words',
  {
    words: text().notNull(),
    /** "name" or "text". */
    kind: text().notNull(),
    target_lang: text().notNull(),
    /** Null until there is an answer. */
    translated: text(),
    version: text().notNull(),
    asked_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.words, table.kind, table.target_lang] }),
  ],
)

/**
 * Pictures of public slides, taken with their words translated, whose bytes lie in the
 * private bucket (F50-AC298). Page 0 is the cover. A row is of the version that is
 * public, and goes with it. What its object was called goes to the leftovers then, by a
 * trigger.
 */
export const translatedShots = sqliteTable(
  'translated_shots',
  {
    deployment_id: text().notNull(),
    page: integer().notNull(),
    language: text().notNull(),
    /** Which words, and how it was taken. */
    tag: text().notNull(),
    /** "shot", or why it needs no translation. */
    outcome: text().notNull(),
    object_key: text(),
    deck_id: text().notNull(),
    kept_at: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deployment_id, table.page, table.language] }),
    index('translated_shots_deck').on(table.deck_id),
    index('translated_shots_object_key').on(table.object_key),
    check('translated_shots_page', sql`${table.page} >= 0`),
    check(
      'translated_shots_object',
      sql`(${table.outcome} = 'shot') = (${table.object_key} IS NOT NULL)`,
    ),
  ],
)

/** Objects of translated pictures that no row names, which a sweep deletes (F50-AC299). */
export const translatedShotLeftovers = sqliteTable(
  'translated_shot_leftovers',
  {
    object_key: text().primaryKey(),
    since: integer().notNull(),
  },
  (table) => [index('translated_shot_leftovers_since').on(table.since)],
)
