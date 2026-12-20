import {
  readDeckMetadata,
  revertDeckMetadata,
  saveDeckMetadata,
} from './metadata-store'
import {
  metadataViewOf,
  parseMetadataForm,
  parseMetadataNotice,
  type MetadataNotice,
} from './metadata-form'
import { frameAdvice } from '../external-slides/frame-policy'
import { registerSource } from '../external-slides/registration-api'
import {
  parseAvailableAt,
  registrationNotice,
  registrationNoticePath,
} from '../external-slides/notice'
import { claimStateOf } from '../reports/authorship-check'
import { readAuthorshipClaim } from '../reports/authorship-store'
import { readSuspension } from '../publication/suspension-store'
import { privatePage } from '../site/private-page-routes'
import { Hono } from 'hono'
import { bodyLength } from '../articles/article'
import { readArticle } from '../articles/store'
import { csrf } from 'hono/csrf'
import { defineHandler } from '../app/handler-routes'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { currentOwner, requireOwner } from '../auth/owner-middleware'
import type { Owner } from '../auth/owner-session'
import {
  formatCursor,
  historyCursorSchema,
  historyEntrySchema,
  type HistoryEntry,
} from './history'
import { HISTORY_PAGE_SIZE, listDeckHistory } from './history-store'
import { markDeckDeleted } from './deletion-store'
import { deckListBody, deckListTitle } from './deck-list-page'
import { deckPageBody, deckPageTitle, deletionMismatchBody } from './deck-page'
import { externalUrlOf, ownDeckName, ownDeckSharePath } from './own-decks'
import {
  confirmsDeletion,
  deletionConfirmationOf,
} from './deletion-confirmation'
import { listOwnDecks } from './own-decks-store'
import {
  accountTitles,
  deckTitles,
  homePagePolicy,
  notFoundBody,
  signInPrompt,
} from './pages'
import { chosenSlug, parseSlugNotice, type SlugNotice } from './slug-name'
import { canRenameDeck, renameDeck } from './rename-store'
import { listDeckSlugs, readHostedDeckOwner, resolveDeck } from './store'
import { slideDownloadLinks } from '../exports/links'
import { exportVersions } from '../exports/versions'
import { recordFrom } from '../metrics/record-routes'
import { langOf } from '../site/lang'
import { kindedOf, parseLinkInput, parseLinkRefusal } from '../links/link'
import { addLink, listLinks, removeLink, setLinkKind } from '../links/store'
import { listLinkCommunityIds } from '../communities/store'
import { notifyCommunityPublishedQuietly } from '../notifications/store'
import { readCalendarsForEventSoon, waitUntilOf } from '../feeds/reader-routes'
import { kindChanges } from '../links/kind-changes'
import { listDeckEvents } from '../events/store'
import { listShownLinks } from '../links/link-page-store'
import { parseResult, pointedId } from '../publication/panel'
import { readHandle } from '../share/store'
import type { Handle } from '../share/handle'
import { deckIdSchema, deckSlugSchema, type DeckSlug } from './deck-id'
import type { Lang } from '../site/i18n'
import { sharePath } from '../share/path'
import { contentBaseOf } from '../preview/config'
import {
  readLatestReady,
  readPointedVersion,
  readPublication,
} from '../publication/store'
import { readTakedown } from '../publication/takedown-store'

// The deck was just read as live; one deleted in between shows no notice.
const takedownOf = (takedown: Awaited<ReturnType<typeof readTakedown>>) =>
  takedown === 'missing' ? null : takedown

const now = () => Math.floor(Date.now() / 1000)
const nextCursor = (page: readonly HistoryEntry[]) => {
  const last = page.at(-1)
  return page.length === HISTORY_PAGE_SIZE && last
    ? formatCursor({ createdAt: last.createdAt, id: last.deploymentId })
    : null
}

const deckPathSchema = z.object({ deck: z.string() })

type DeckEnv = { Bindings: Env; Variables: { owner: Owner } }

/** The author's pages for their decks, and the forms on them. */
export const deckForms = new Hono<DeckEnv>()

deckForms.get(
  '/',
  defineHandler(async (c) => {
    const owner = await currentOwner(c)
    const lang = langOf(c)
    if (!owner)
      return privatePage(
        c,
        accountTitles(lang).signInTitle,
        signInPrompt(lang),
        401,
      )
    const contentBase = contentBaseOf(c.env)
    const notice = registrationNotice.safeParse(c.req.query('registration'))
    const claimId = c.req.query('claim')
    const claimDeck = deckIdSchema.safeParse(claimId)
    const [decks, handle, claim] = await Promise.all([
      listOwnDecks(c.env.DB, owner.userId),
      readHandle(c.env.DB, owner.userId),
      notice.success && notice.data === 'claimed' && claimDeck.success
        ? readAuthorshipClaim(c.env.DB, claimDeck.data, owner.userId)
        : undefined,
    ])
    const state = claim && claimStateOf(claim).kind
    const issued = state === 'issued' || state === 'requested'
    return privatePage(
      c,
      deckListTitle(lang),
      deckListBody(
        decks,
        lang,
        contentBase,
        handle,
        notice.success ? notice.data : undefined,
        claimId,
        parseAvailableAt(c.req.query('available')),
        issued,
      ),
      200,
      'wide',
      homePagePolicy(contentBase).replace(
        "style-src 'unsafe-inline'",
        "style-src 'self'",
      ),
    )
  }),
)

/**
 * The page that connected a repository is gone; slides are added by dropping
 * them on the list. Old links land there.
 */
deckForms.get(
  '/new',
  defineHandler((c) => c.redirect('/my/slides', 303)),
)

deckForms.post(
  '/register-external',
  defineHandler(csrf(), requireOwner, async (c) => {
    const owner = c.get('owner').userId
    if (await readSuspension(c.env.DB, owner))
      return c.redirect('/my/slides?registration=not_allowed', 303)
    const form = await c.req.parseBody()
    const result = await registerSource(
      c.env,
      owner,
      typeof form.url === 'string' ? form.url : '',
    )
    if (result.kind === 'created' || result.kind === 'existing')
      return c.redirect('/my/slides/' + result.slug, 303)
    // A claimant who already issued a code is not checked here: the notice
    // leads them back to their dispute (F47-AC59).
    return c.redirect(registrationNoticePath(result), 303)
  }),
)

/**
 * Saves the title and description the author changed. Every outcome goes
 * back to the slide's page, which says what came of it.
 */
deckForms.post(
  '/:deck/metadata',
  defineHandler({ param: deckPathSchema })(
    csrf(),
    requireOwner,
    async (c, { param }) => {
      const owner = c.get('owner').userId
      const deck = await resolveDeck(c.env.DB, owner, param.deck)
      if (!deck) return c.notFound()
      const back = (notice: MetadataNotice) =>
        c.redirect(`/my/slides/${deck.slug}?metadata=${notice}`, 303)
      const form = parseMetadataForm(await c.req.parseBody())
      if (form.kind === 'revert') {
        if (!(await revertDeckMetadata(c.env.DB, deck.id, owner, form.field)))
          return c.notFound()
        return back('reverted')
      }
      if (form.kind !== 'changes') return back(form.kind)
      if (!(await saveDeckMetadata(c.env.DB, deck.id, owner, form.changes)))
        return c.notFound()
      return back('saved')
    },
  ),
)

type OwnDeckSummary = Awaited<ReturnType<typeof listOwnDecks>>[number]

const deckNameOf = (summary: OwnDeckSummary | undefined, slug: DeckSlug) =>
  summary ? ownDeckName(summary) : slug

/** Whether the slide is external, and the advice when its source refuses frames. */
function sourceViewOf(
  summary: OwnDeckSummary | undefined,
  origin: string,
  lang: Lang,
) {
  if (!summary || !('external' in summary))
    return { source: 'hosted' as const, frameWarning: null }
  const refusal = summary.external.frameRefusal
  return {
    source: {
      kind: 'external' as const,
      published: summary.isPublic,
      url: summary.external.normalizedUrl,
    },
    frameWarning: refusal ? frameAdvice(refusal, origin, lang) : null,
  }
}

function shareUrlOf(
  handle: Handle,
  summary: OwnDeckSummary | undefined,
  slug: DeckSlug,
  origin: string,
) {
  const path = summary
    ? ownDeckSharePath(handle, summary)
    : sharePath(handle, slug)
  return new URL(path, origin).href
}

deckForms.get(
  '/:deck',
  defineHandler({ param: deckPathSchema })(async (c, { param }) => {
    const owner = await currentOwner(c)
    if (!owner) {
      const lang = langOf(c)
      return privatePage(
        c,
        accountTitles(lang).signInTitle,
        signInPrompt(lang),
        401,
      )
    }
    const deck = await resolveDeck(c.env.DB, owner.userId, param.deck)
    const publication =
      deck && (await readPublication(c.env.DB, deck.id, owner.userId))
    const lang = langOf(c)
    const t = deckTitles(lang)
    // Unknown and foreign decks look the same.
    if (!deck || !publication)
      return privatePage(c, t.notFoundTitle, notFoundBody(lang), 404)
    const pointedDeployment = pointedId(publication)
    const contentBase = contentBaseOf(c.env)
    const [
      pointed,
      latest,
      handle,
      metadata,
      [summary],
      takedown,
      renamable,
      links,
      article,
      deckEvents,
      shown,
    ] = await Promise.all([
      pointedDeployment
        ? readPointedVersion(c.env.DB, deck.id, pointedDeployment)
        : null,
      readLatestReady(c.env.DB, deck.id),
      contentBase ? readHandle(c.env.DB, owner.userId) : null,
      readDeckMetadata(c.env.DB, deck.id, pointedDeployment),
      listOwnDecks(c.env.DB, owner.userId, deck.slug),
      readTakedown(c.env.DB, deck.id),
      canRenameDeck(c.env.DB, deck.id),
      listLinks(c.env.DB, deck.id),
      readArticle(c.env.DB, deck.id),
      listDeckEvents(c.env.DB, deck.id),
      listShownLinks(c.env.DB, deck.id),
    ])
    const name = metadata?.manual_title ?? deckNameOf(summary, deck.slug)
    return privatePage(
      c,
      deckPageTitle(lang),
      deckPageBody(
        {
          slug: deck.slug,
          name,
          metadata: metadataViewOf(
            metadata,
            name,
            parseMetadataNotice(c.req.query('metadata')),
          ),
          ...sourceViewOf(summary, c.env.PUBLIC_ORIGIN, lang),
          authorshipVerified: c.req.query('authorship') === 'verified',
          handle,
          shareUrl:
            handle &&
            shareUrlOf(handle, summary, deck.slug, c.env.PUBLIC_ORIGIN),
          deletionConfirm: deletionConfirmationOf(
            deck.slug,
            externalUrlOf(summary),
          ).shown,
          urlName: {
            renamable,
            notice: parseSlugNotice(c.req.query('slug')),
          },
          links: {
            list: links,
            notice: parseLinkRefusal(c.req.query('links')),
          },
          events: deckEvents,
          shown,
          article: article && { article, length: bodyLength(article.body) },
          publication: {
            state: publication,
            takedown: takedownOf(takedown),
            pointed,
            latest,
            result: parseResult(c.req.query('result')),
            delivery: contentBase !== null,
          },
          downloads: slideDownloadLinks(
            {
              slug: deck.slug,
              versions: exportVersions(
                publication.publication,
                pointed,
                latest,
              ),
              hasArticle: article !== null,
            },
            lang,
          ),
        },
        lang,
      ),
      200,
      'wide',
      homePagePolicy(contentBase).replace(
        "style-src 'unsafe-inline'",
        "style-src 'self'",
      ),
    )
  }),
)

/**
 * Changes the URL name of a slide nobody was given the URL of yet. Every
 * outcome goes back to the slide's page, which says what came of it.
 */
deckForms.post(
  '/:deck/slug',
  defineHandler({ param: deckPathSchema })(
    csrf(),
    requireOwner,
    async (c, { param }) => {
      const lang = langOf(c)
      const ownerUserId = c.get('owner').userId
      const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
      // This form changes only the share address of a hosted slide.
      if (
        !deck ||
        deck.deleted ||
        !(await readHostedDeckOwner(c.env.DB, deck.id))
      )
        return privatePage(
          c,
          deckTitles(lang).notFoundTitle,
          notFoundBody(lang),
          404,
        )
      const back = (slug: string, notice: SlugNotice) =>
        c.redirect(`/my/slides/${slug}?slug=${notice}`, 303)
      const form = await c.req.parseBody()
      const chosen = chosenSlug(typeof form.slug === 'string' ? form.slug : '')
      if (!chosen.ok) return back(deck.slug, chosen.reason)
      if (chosen.slug === deck.slug) return back(deck.slug, 'renamed')
      const result = await renameDeck(c.env.DB, {
        ownerUserId,
        deckId: deck.id,
        slug: chosen.slug,
      })
      if (result === 'missing')
        return privatePage(
          c,
          deckTitles(lang).notFoundTitle,
          notFoundBody(lang),
          404,
        )
      return result === 'renamed'
        ? back(chosen.slug, 'renamed')
        : back(deck.slug, result)
    },
  ),
)

/**
 * Adds a related link to the author's slide. Every outcome goes back to the
 * slide's page; a refusal carries its reason in the address.
 */
deckForms.post(
  '/:deck/links',
  defineHandler({ param: deckPathSchema })(
    csrf(),
    requireOwner,
    async (c, { param }) => {
      const lang = langOf(c)
      const ownerUserId = c.get('owner').userId
      const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
      // Unknown and foreign decks look the same.
      if (!deck || deck.deleted)
        return privatePage(
          c,
          deckTitles(lang).notFoundTitle,
          notFoundBody(lang),
          404,
        )
      const back = (reason?: string) =>
        c.redirect(
          `/my/slides/${deck.slug}${reason ? `?links=${reason}` : ''}#links`,
          303,
        )
      const form = await c.req.parseBody()
      const parsed = parseLinkInput({
        kind: form.kind,
        url: form.url,
        title: form.title,
      })
      if (!parsed.ok) return back(parsed.reason)
      const linkId = crypto.randomUUID()
      const result = await addLink(c.env.DB, {
        deckId: deck.id,
        ownerUserId,
        link: parsed.link,
        now: now(),
        linkId,
      })
      if (result === 'added') {
        recordFrom(c, { name: 'related_link_added', deckId: deck.id })
        // A slide that is public may now be in a community, whatever the kind
        // of the link (F20-AC21).
        await notifyCommunityPublishedQuietly(c.env.DB, {
          deckId: deck.id,
          now: now(),
          linkId,
        })
      }
      if (result === 'added' && parsed.link.kind === 'event')
        await readCalendarsForEventSoon(
          c.env,
          waitUntilOf(c),
          parsed.link.event,
        )
      if (result === 'missing')
        return privatePage(
          c,
          deckTitles(lang).notFoundTitle,
          notFoundBody(lang),
          404,
        )
      return back(result === 'added' ? undefined : result)
    },
  ),
)

/**
 * Saves the kinds chosen again in the list of related links. A link whose
 * kind changed leaves its event, and joins one when it becomes an event.
 */
deckForms.post(
  '/:deck/links/kinds',
  defineHandler({ param: deckPathSchema })(
    csrf(),
    requireOwner,
    async (c, { param }) => {
      const lang = langOf(c)
      const ownerUserId = c.get('owner').userId
      const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
      if (!deck || deck.deleted)
        return privatePage(
          c,
          deckTitles(lang).notFoundTitle,
          notFoundBody(lang),
          404,
        )
      const changes = kindChanges(
        await listLinks(c.env.DB, deck.id),
        await c.req.parseBody(),
      )
      if (!changes.ok)
        return c.redirect(`/my/slides/${deck.slug}?links=kind#links`, 303)
      for (const change of changes.changes) {
        const kinding = kindedOf(change.kind, change.url)
        if (!kinding) continue
        // A change of kind can move the link between being matched by its event
        // and by the host it was written with (`URL.host` keeps a port, the
        // written host does not), so it may bring the slide into a community it
        // was not in, whatever the new kind.
        const before = await listLinkCommunityIds(c.env.DB, change.id)
        const changed = await setLinkKind(c.env.DB, {
          deckId: deck.id,
          ownerUserId,
          linkId: change.id,
          kinding,
          now: now(),
        })
        if (changed !== 'changed') continue
        // Only the communities the link was not in before are told.
        await notifyCommunityPublishedQuietly(c.env.DB, {
          deckId: deck.id,
          now: now(),
          linkId: change.id,
          exceptCommunities: before,
        })
        if (kinding.kind === 'event')
          await readCalendarsForEventSoon(c.env, waitUntilOf(c), kinding.event)
      }
      return c.redirect(`/my/slides/${deck.slug}#links`, 303)
    },
  ),
)

deckForms.post(
  '/:deck/links/:link/delete',
  defineHandler({ param: deckPathSchema.extend({ link: z.string() }) })(
    csrf(),
    requireOwner,
    async (c, { param }) => {
      const lang = langOf(c)
      const ownerUserId = c.get('owner').userId
      const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
      if (!deck || deck.deleted)
        return privatePage(
          c,
          deckTitles(lang).notFoundTitle,
          notFoundBody(lang),
          404,
        )
      await removeLink(c.env.DB, {
        deckId: deck.id,
        ownerUserId,
        linkId: param.link,
      })
      return c.redirect(`/my/slides/${deck.slug}#links`, 303)
    },
  ),
)

deckForms.post(
  '/:deck/delete',
  defineHandler({ param: deckPathSchema })(
    csrf(),
    requireOwner,
    async (c, { param }) => {
      const lang = langOf(c)
      const t = deckTitles(lang)
      const ownerUserId = c.get('owner').userId
      const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
      // Unknown and foreign decks look the same.
      if (!deck) return privatePage(c, t.notFoundTitle, notFoundBody(lang), 404)
      const [form, [summary]] = await Promise.all([
        c.req.parseBody(),
        listOwnDecks(c.env.DB, ownerUserId, deck.slug),
      ])
      const confirmation = deletionConfirmationOf(
        deck.slug,
        externalUrlOf(summary),
      )
      if (!confirmsDeletion(confirmation, String(form.confirm ?? '')))
        return privatePage(
          c,
          t.deleteFailedTitle,
          deletionMismatchBody(deck.slug, lang),
          400,
        )
      const result = await markDeckDeleted(c.env.DB, {
        deckId: deck.id,
        ownerUserId,
        now: now(),
      })
      // Unknown and foreign decks look the same.
      if (result === 'not_found')
        return privatePage(c, t.notFoundTitle, notFoundBody(lang), 404)
      return c.redirect('/my/slides', 303)
    },
  ),
)

/** Owner-only JSON API for decks. */
export const deckApi = new Hono<DeckEnv>()

deckApi.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  await next()
})

deckApi.get(
  '/',
  defineHandler({
    response: z.strictObject({
      decks: z.array(z.strictObject({ deck: deckSlugSchema })),
    }),
  })(requireOwner, async (c) => {
    const slugs = await listDeckSlugs(c.env.DB, c.get('owner').userId)
    return { decks: slugs.map((deck) => ({ deck })) }
  }),
)

// Second trial of defineHandler (#1372). requireOwner passed before the
// handler gives it the owner's type, so no factory is needed.
const historyQuerySchema = z.object({ before: historyCursorSchema.optional() })
const historyPageSchema = z.strictObject({
  deployments: z.array(historyEntrySchema),
  nextCursor: z.string().nullable(),
})

deckApi.get(
  '/:deck/deployments',
  defineHandler({
    param: deckPathSchema,
    query: historyQuerySchema,
    response: historyPageSchema,
  })(requireOwner, async (c, { param, query }) => {
    const ownerUserId = c.get('owner').userId
    const deck = await resolveDeck(c.env.DB, ownerUserId, param.deck)
    const history =
      deck &&
      (await listDeckHistory(c.env.DB, {
        deckId: deck.id,
        ownerUserId,
        now: now(),
        before: query.before,
      }))
    if (!deck || !history)
      throw new HTTPException(404, {
        res: c.json({ error: 'Deck not found' }, 404),
      })
    return { deployments: history, nextCursor: nextCursor(history) }
  }),
)
