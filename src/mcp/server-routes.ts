import { defineHandler } from '../app/handler-routes'
import {
  createMcpHandler,
  McpServer,
  type ScopeChallengeHandler,
} from '@modelcontextprotocol/server'
import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { listOwnDecks } from '../decks/own-decks-store'
import { resolveDeck } from '../decks/store'
import { withoutHostingConfig } from '../uploads/ignored-files'
import { parseInventoryStructure } from '../uploads/inventory'
import { readHandle } from '../share/store'
import { TITLE_SCAN_BYTES, titleOf } from '../uploads/title'
import { withinLimit } from '../site/rate-limit-middleware'
import { RETRY_AFTER_SECONDS } from '../site/rate-limit-policy'
import { SERVICE_NAME } from '../site/service'
import { readBounded, type UploadTarget } from '../uploads/api'
import { bearerOf, challengeOf, isAllowedOrigin } from './access'
import { readGrant, touchGrant } from './access-store'
import { hashToken } from './authorization'
import {
  addRelatedLink,
  getArticleDraft,
  linksView,
  putArticleDraft,
  removeRelatedLink,
} from './article-api'
import { addTalk, listTalks, removeTalk, updateTalk } from './external-talk-api'
import { communityRole } from '../communities/role-store'
import { getStickyNotes } from './sticky-notes-api'
import { exportAccount } from './export-api'
import { getSlideFiles } from './slide-files-api'
import { saveExternalSlide } from './external-slide-api'
import { changeSlidePublication } from './publication-api'
import { mayAct } from './may-act-store'
import { prepareTextFiles, type TextFile } from './files'
import {
  acceptedScopes,
  getInput,
  saveInput,
  removeInput,
  type GetPayload,
  type SavePayload,
  type RemovePayload,
} from './object-tools'
import { MCP_PATH, RESOURCE_METADATA_PATH } from './oauth-metadata'
import type { Scope } from './scope'
import { finalizeUpload, sendAndFinalize, startFor } from './receive-api'
import { readNewestUpload, readUploadSlide } from './slides-store'
import {
  putView,
  refusalResult,
  SERVER_INSTRUCTIONS,
  slideView,
  statusView,
  TOOL_DESCRIPTIONS,
  toolError,
  toolResult,
  uploadPlan,
  type ToolResult,
} from './tools'
import { outcomeOf, recordToolUse, type ToolName } from './tool-use'
import { withHelpUrl } from './refusal-help'
import { recordPublished, type Published } from '../metrics/published-routes'
import { record } from '../metrics/record-routes'

const now = () => Math.floor(Date.now() / 1000)
const NO_STORE = { 'Cache-Control': 'no-store' }

/** What a tool needs of the request it serves. */
type Session = Readonly<{
  env: Env
  ownerUserId: string
  /** The connection itself: the addresses of files are made for it alone. */
  grantId: string
  onPublished: (event: Published) => Promise<void>
  mayAct: () => Promise<boolean>
  /** What the connection was allowed; see scope.ts. */
  scopes: readonly Scope[]
}>

/**
 * Runs a tool for an owner who may act; refuses for one who may not. The
 * call is counted once, by tool and outcome only (D-71): a count that fails
 * is no reason to fail the answer.
 */
const guarded =
  <Args extends GetPayload | SavePayload | RemovePayload>(
    session: Session,
    tool: ToolName,
    run: (args: Args) => Promise<ToolResult>,
  ) =>
  async ({ payload: args }: { payload: Args }): Promise<ToolResult> => {
    let result: ToolResult
    if (!(await session.mayAct())) result = toolError('not_allowed')
    else if (
      args.object === 'external_talk_listing' &&
      args.communityId !== undefined &&
      !(await communityRole(
        session.env.DB,
        args.communityId,
        session.ownerUserId,
      ))
    )
      result = refusalResult(
        'not_community_admin',
        'Only administrators and moderators of this community can manage its external slides.',
      )
    else result = await run(args)
    try {
      recordToolUse(session.env, { tool, outcome: outcomeOf(result) })
    } catch {
      // Counting never changes what the agent is told.
    }
    // The write to Analytics Engine is made here, a routes file: `tool-use.ts`
    // is in the pure layer and may not reach the binding (F40-AC9).
    record(session.env, { name: 'mcp_tool_called', tool })
    return withHelpUrl(result, session.env.PUBLIC_ORIGIN)
  }

async function listSlides({ env, ownerUserId }: Session): Promise<ToolResult> {
  const [handle, decks] = await Promise.all([
    readHandle(env.DB, ownerUserId),
    listOwnDecks(env.DB, ownerUserId),
  ])
  return toolResult({
    slides: decks.map((deck) => slideView(env.PUBLIC_ORIGIN, handle, deck)),
  })
}

async function getStatus(
  { env, ownerUserId }: Session,
  slug: string,
): Promise<ToolResult> {
  // The slug is looked up among the owner's own slides: another author's
  // slide and one that does not exist are the same answer.
  const found = await resolveDeck(env.DB, ownerUserId, slug)
  const [deck] = found
    ? await listOwnDecks(env.DB, ownerUserId, found.slug)
    : []
  if (!found || !deck) return toolError('unknown_slide')
  const [handle, newest, relatedLinks] = await Promise.all([
    readHandle(env.DB, ownerUserId),
    readNewestUpload(env.DB, found.id),
    linksView(env, found.id),
  ])
  return toolResult({
    ...statusView(env.PUBLIC_ORIGIN, handle, deck, newest),
    relatedLinks,
  })
}

/**
 * Puts text files up through the same start, per-file send and finalize as
 * any upload. Receiving never writes a deck's publication, so what readers
 * see is untouched: a new slide is private, and a public slide keeps its
 * public version.
 */
async function putFiles(
  session: Session,
  target: (files: PreparedText) => UploadTarget,
  files: readonly TextFile[],
): Promise<ToolResult> {
  const prepared = await prepareTextFiles(files)
  if (!prepared.ok) return refusalResult(prepared.error, prepared.message)
  const start = await startFor(session, target(prepared), prepared.inventory)
  if (!start.ok) return refusalResult(start.refusal.code, start.refusal.message)
  const { started } = start
  const sent = await sendAndFinalize(session.env, started, prepared.bytes)
  if (!sent.ok) return refusalResult(sent.refusal.code, sent.refusal.message)
  return toolResult(
    putView(
      session.env.PUBLIC_ORIGIN,
      started.slug,
      sent.uploadId,
      await readHandle(session.env.DB, session.ownerUserId),
    ),
  )
}
type PreparedText = Extract<
  Awaited<ReturnType<typeof prepareTextFiles>>,
  { ok: true }
>

async function replaceSlide(
  session: Session,
  slug: string,
  files: readonly TextFile[],
): Promise<ToolResult> {
  const deck = await resolveDeck(session.env.DB, session.ownerUserId, slug)
  if (!deck || deck.deleted) return toolError('unknown_slide')
  return putFiles(session, () => ({ kind: 'version', deck }), files)
}

/**
 * The name a new slide's URL is made from: the title the agent gives, or
 * else the `<title>` of its index.html, as a dropped file's is read.
 */
function nameOf(title: string | undefined, prepared: PreparedText) {
  const head = new TextDecoder().decode(
    prepared.bytes.get('index.html')?.subarray(0, TITLE_SCAN_BYTES),
  )
  return { title: title ?? titleOf(head) }
}

/** Makes a new slide of the owner's from text files. */
const putSlide = (
  session: Session,
  title: string | undefined,
  files: readonly TextFile[],
) =>
  putFiles(
    session,
    (prepared) => ({ kind: 'new', name: nameOf(title, prepared) }),
    files,
  )

type ListedFile = Readonly<{ path: string; size: number; sha256: string }>

/**
 * The inventory of the files an agent lists, or null when it is not one.
 * `_redirects` and `_headers` at the top are left out first: they are not
 * part of the slide, so no URL is planned for them (F22-AC52, F22-AC54).
 */
function inventoryOf(files: readonly ListedFile[]) {
  try {
    return parseInventoryStructure({
      entry: 'index.html',
      files: withoutHostingConfig(files),
    })
  } catch {
    return null
  }
}

/**
 * Starts an upload the agent sends itself, file by file over HTTP, with the
 * upload's own short-lived credential.
 */
async function beginUpload(
  session: Session,
  args: BeginArguments,
): Promise<ToolResult> {
  const { env, ownerUserId } = session
  const inventory = inventoryOf(args.files)
  if (!inventory)
    return refusalResult(
      'invalid_files',
      'The list is not a set of static files the service takes. List index.html at the top level, plain relative paths without "..", hidden files or repeats, static web file types only, and each file’s size and lowercase hex SHA-256.',
    )
  const target = await targetOf(env, ownerUserId, args)
  if (!target) return toolError('unknown_slide')
  const start = await startFor(session, target, inventory)
  if (!start.ok) return refusalResult(start.refusal.code, start.refusal.message)
  return toolResult(uploadPlan(env.PUBLIC_ORIGIN, start.started))
}
type BeginArguments = Readonly<{
  slide?: string
  title?: string
  files: readonly ListedFile[]
}>

/**
 * What an upload is begun for: the owner's own slide the agent names, or,
 * when it names none, a new slide. Null when the slide named is not theirs.
 */
async function targetOf(
  env: Env,
  ownerUserId: string,
  { slide, title }: BeginArguments,
): Promise<UploadTarget | null> {
  if (slide === undefined) return { kind: 'new', name: { title } }
  const deck = await resolveDeck(env.DB, ownerUserId, slide)
  return deck && !deck.deleted ? { kind: 'version', deck } : null
}

/** Finalizes an upload of the owner's own slide with its credential. */
async function finishUpload(
  { env, ownerUserId }: Session,
  uploadId: string,
  credential: string,
): Promise<ToolResult> {
  const slug = await readUploadSlide(env.DB, ownerUserId, uploadId)
  if (slug === null) return toolError('unknown_upload')
  const done = await finalizeUpload(env, uploadId, credential)
  if (!done.ok) return refusalResult(done.refusal.code, done.refusal.message)
  return toolResult(
    putView(
      env.PUBLIC_ORIGIN,
      slug,
      uploadId,
      await readHandle(env.DB, ownerUserId),
    ),
  )
}

async function getObject(
  session: Session,
  args: GetPayload,
): Promise<ToolResult> {
  switch (args.object) {
    case 'slide':
      return args.slide === undefined
        ? listSlides(session)
        : getStatus(session, args.slide)
    case 'slide_files':
      return getSlideFiles(session, args.slide, args.cursor)
    case 'sticky_notes':
      return getStickyNotes(session, args)
    case 'account':
      return exportAccount(session)
    case 'article':
      return getArticleDraft(session, args.slide)
    case 'external_talk_listing':
      return listTalks(session, args)
  }
}

async function saveObject(
  session: Session,
  args: SavePayload,
): Promise<ToolResult> {
  switch (args.object) {
    case 'slide':
      if ('url' in args)
        return saveExternalSlide(session.env, session.ownerUserId, args.url)
      return 'slide' in args
        ? replaceSlide(session, args.slide, args.files)
        : putSlide(session, args.title, args.files)
    case 'slide_publication':
      return changeSlidePublication(session, args.slide, args.action)
    case 'slide_upload':
      return 'uploadId' in args
        ? finishUpload(session, args.uploadId, args.credential)
        : beginUpload(session, args)
    case 'article':
      return putArticleDraft(session, args.slide, args.body, args.revision)
    case 'related_link':
      return addRelatedLink(session, args.slide, args)
    case 'external_talk_listing':
      return 'listingId' in args
        ? updateTalk(session, args)
        : addTalk(session, args)
  }
}

function removeObject(
  session: Session,
  args: RemovePayload,
): Promise<ToolResult> {
  return args.object === 'related_link'
    ? removeRelatedLink(session, args.slide, args.linkId)
    : removeTalk(session, args)
}

function scopeChallenge(
  session: Session,
  tool: ToolName,
): ScopeChallengeHandler {
  return async ({ request }) => {
    const scopes = acceptedScopes(tool, request.params?.arguments)
    if (
      !scopes ||
      scopes.some((scope) => session.scopes.includes(scope)) ||
      !(await session.mayAct())
    )
      return
    record(session.env, { name: 'mcp_tool_called', tool })
    return {
      scopes: [scopes[0], ...session.scopes],
      errorDescription: `Allow the additional permission from your agent and retry. Help: ${new URL('/help/agent/reconnect', session.env.PUBLIC_ORIGIN).href}`,
    }
  }
}

/** Register only the three user-facing operations. Authorization depends on the selected object. */
function slideServer(session: Session): McpServer {
  const server = new McpServer(
    { name: SERVICE_NAME, version: '1.0.0' },
    { instructions: SERVER_INSTRUCTIONS },
  )
  server.registerTool(
    'get',
    {
      description: TOOL_DESCRIPTIONS.get,
      inputSchema: getInput,
      annotations: { readOnlyHint: true, openWorldHint: false },
      scopeChallenge: scopeChallenge(session, 'get'),
    },
    guarded(session, 'get', (args: GetPayload) => getObject(session, args)),
  )
  server.registerTool(
    'save',
    {
      description: TOOL_DESCRIPTIONS.save,
      inputSchema: saveInput,
      // Saving a draft or a listing can overwrite its previous values.
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
      scopeChallenge: scopeChallenge(session, 'save'),
    },
    guarded(session, 'save', (args: SavePayload) => saveObject(session, args)),
  )
  server.registerTool(
    'remove',
    {
      description: TOOL_DESCRIPTIONS.remove,
      inputSchema: removeInput,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        openWorldHint: false,
      },
      scopeChallenge: scopeChallenge(session, 'remove'),
    },
    guarded(session, 'remove', (args: RemovePayload) =>
      removeObject(session, args),
    ),
  )
  return server
}

/**
 * The largest request read: a megabyte of text in a tool's arguments, with
 * room for what JSON adds when it escapes it.
 */
export const MAX_MESSAGE_BYTES = 3 * 1024 * 1024

type Message =
  | Readonly<{ ok: true; message: unknown }>
  | Readonly<{ ok: false; status: 400 | 413; code: number; message: string }>

/**
 * The one JSON-RPC message of a request. An array of messages is refused:
 * the per-IP budget counts requests, and a batch would run a hundred tool
 * calls for one of them. Clients have had no batches since the 2025-06-18
 * revision.
 */
async function readMessage(request: Request): Promise<Message> {
  let text: string
  try {
    text = new TextDecoder().decode(
      await readBounded(request, MAX_MESSAGE_BYTES),
    )
  } catch (error) {
    if (!(error instanceof HTTPException)) throw error
    return {
      ok: false,
      status: 413,
      code: -32600,
      message: 'Request too large',
    }
  }
  let message: unknown
  try {
    message = JSON.parse(text)
  } catch {
    return { ok: false, status: 400, code: -32700, message: 'Parse error' }
  }
  return Array.isArray(message)
    ? {
        ok: false,
        status: 400,
        code: -32600,
        message: 'Batches are not accepted; send one message per request',
      }
    : { ok: true, message }
}

/**
 * The MCP endpoint. It acts on a bearer token alone and never reads a
 * cookie: the author's browser session means nothing here.
 */
export const mcpServerRoutes = new Hono<{ Bindings: Env }>()

mcpServerRoutes.all(
  MCP_PATH,
  defineHandler(async (c) => {
    const origin = c.env.PUBLIC_ORIGIN
    if (!isAllowedOrigin(c.req.header('origin'), origin))
      return c.json({ error: 'Origin not allowed' }, 403, NO_STORE)
    if (c.req.method !== 'POST')
      return c.json({ error: 'Method not allowed' }, 405, {
        ...NO_STORE,
        Allow: 'POST',
      })
    if (!(await withinLimit(c.env, 'uploads', c.req.raw)))
      return c.json({ error: 'Too many requests; retry later' }, 429, {
        ...NO_STORE,
        'Retry-After': String(RETRY_AFTER_SECONDS),
      })
    const token = bearerOf(c.req.header('authorization'))
    const at = now()
    const grant =
      token && (await readGrant(c.env.DB, await hashToken(token), at))
    if (!token || !grant)
      return c.json({ error: 'Authorization required' }, 401, {
        ...NO_STORE,
        'WWW-Authenticate': challengeOf(origin, token !== null),
      })
    const body = await readMessage(c.req.raw)
    if (!body.ok)
      return c.json(
        {
          jsonrpc: '2.0',
          error: { code: body.code, message: body.message },
          id: null,
        },
        body.status,
        NO_STORE,
      )
    await touchGrant(c.env.DB, grant.id, at)
    let eligibility: Promise<boolean> | undefined
    const session = {
      onPublished: (event: Published) => recordPublished(c, event),
      mayAct: () => (eligibility ??= mayAct(c.env.DB, grant.ownerUserId)),
      env: c.env,
      ownerUserId: grant.ownerUserId,
      grantId: grant.id,
      scopes: grant.scopes,
    }
    const response = await createMcpHandler(() => slideServer(session)).fetch(
      c.req.raw,
      {
        authInfo: {
          resourceMetadataUrl: new URL(RESOURCE_METADATA_PATH, origin).href,
          token,
          clientId: grant.clientId,
          scopes: [...grant.scopes],
        },
        parsedBody: body.message,
      },
    )
    response.headers.set('Cache-Control', 'no-store')
    return response
  }),
)
