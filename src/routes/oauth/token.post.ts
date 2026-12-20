import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { HTTPException } from 'hono/http-exception'
import { withinLimit } from '../../site/rate-limit-middleware'
import { RETRY_AFTER_SECONDS } from '../../site/rate-limit-policy'
import { readBounded } from '../../uploads/api-shared-routes'
import {
  ACCESS_TOKEN_PREFIX,
  ACCESS_TOKEN_SECONDS,
  hashToken,
  parseTokenRequest,
  grantIdOf,
  refreshTokenOf,
  REFRESH_TOKEN_SECONDS,
  tokenOf,
  verifiesChallenge,
  type TokenError,
  type TokenRequest,
} from '../../mcp/authorization'
import { mcpResource } from '../../mcp/oauth-metadata'
import { scopeText, type Scope } from '../../mcp/scope'
import {
  insertGrant,
  readClient,
  rotateGrant,
  takeCode,
  type TokenHashes,
} from '../../mcp/oauth-store'
import { NO_STORE, now } from '../../mcp/oauth-shared-routes'

const MAX_TOKEN_REQUEST_BYTES = 16 * 1024

const MAX_CLIENT_ID_LENGTH = 100

const FORM = /^application\/x-www-form-urlencoded[ \t]*(?:;|$)/i

const random = () => crypto.getRandomValues(new Uint8Array(32))

/**
 * A new pair of tokens for a grant, with what is stored of them: their
 * hashes.
 */
async function newTokens(grantId: string, at: number) {
  const access = `${ACCESS_TOKEN_PREFIX}${tokenOf(random())}`
  const refresh = refreshTokenOf(grantId, random())
  const hashes: TokenHashes = {
    accessTokenHash: await hashToken(access),
    accessExpiresAt: at + ACCESS_TOKEN_SECONDS,
    refreshTokenHash: await hashToken(refresh),
    refreshExpiresAt: at + REFRESH_TOKEN_SECONDS,
  }
  return { access, refresh, hashes }
}

type Tokens = Awaited<ReturnType<typeof newTokens>> &
  Readonly<{ scopes: readonly Scope[] }>

/** Replaces the tokens of the grant the refresh token names, or null. */
async function refreshed(
  database: D1Database,
  request: Extract<TokenRequest, { grant: 'refresh_token' }>,
  at: number,
): Promise<Tokens | null> {
  const id = grantIdOf(request.refreshToken)
  if (id === null) return null
  const tokens = await newTokens(id, at)
  const rotated = await rotateGrant(
    database,
    {
      id,
      clientId: request.clientId,
      refreshTokenHash: await hashToken(request.refreshToken),
    },
    tokens.hashes,
    at,
  )
  return rotated ? { ...tokens, scopes: rotated.scopes } : null
}

/**
 * The tokens of the grant the request asks for, saved as hashes, or null
 * when it is not given. A code is taken out before it is checked, so one
 * that fails any check cannot be tried again.
 */
async function grant(
  database: D1Database,
  request: TokenRequest,
  at: number,
): Promise<Tokens | null> {
  if (request.grant === 'refresh_token') return refreshed(database, request, at)
  const code = await takeCode(database, await hashToken(request.code), at)
  if (
    !code ||
    code.clientId !== request.clientId ||
    code.redirectUri !== request.redirectUri ||
    !(await verifiesChallenge(request.codeVerifier, code.codeChallenge))
  )
    return null
  const id = crypto.randomUUID()
  const tokens = await newTokens(id, at)
  const saved = await insertGrant(
    database,
    {
      id,
      previousGrantId: code.previousGrantId,
      clientId: code.clientId,
      ownerUserId: code.ownerUserId,
      scopes: code.scopes,
    },
    tokens.hashes,
    at,
  )
  return saved ? { ...tokens, scopes: code.scopes } : null
}

/** The posted form's fields, or null when the body is not a small form. */
async function readForm(request: Request) {
  if (!FORM.test(request.headers.get('Content-Type') ?? '')) return null
  try {
    const bytes = await readBounded(request, MAX_TOKEN_REQUEST_BYTES)
    return Object.fromEntries(
      new URLSearchParams(new TextDecoder().decode(bytes)),
    )
  } catch (error) {
    if (error instanceof HTTPException) return null
    throw error
  }
}

export default defineHandler({
  response: z.strictObject({
    access_token: z.string(),
    token_type: z.string(),
    expires_in: z.number().int(),
    refresh_token: z.string(),
    scope: z.string(),
  }),
})(async (c) => {
  const refuse = (error: TokenError) =>
    new HTTPException(400, { res: c.json({ error }, 400, NO_STORE) })
  if (!(await withinLimit(c.env, 'auth', c.req.raw)))
    throw new HTTPException(429, {
      res: c.json({ error: 'rate_limited' }, 429, {
        ...NO_STORE,
        'Retry-After': String(RETRY_AFTER_SECONDS),
      }),
    })
  const form = await readForm(c.req.raw)
  if (!form) throw refuse('invalid_request')
  const parsed = parseTokenRequest(form, mcpResource(c.env.PUBLIC_ORIGIN))
  if (!parsed.ok) throw refuse(parsed.error)
  // A client that is gone is told so, as RFC 6749 5.2 says, so that an
  // agent holding its ID registers again instead of retrying for ever.
  const { clientId } = parsed.request
  if (
    clientId.length > MAX_CLIENT_ID_LENGTH ||
    !(await readClient(c.env.DB, clientId))
  )
    throw new HTTPException(401, {
      res: c.json({ error: 'invalid_client' }, 401, NO_STORE),
    })
  const tokens = await grant(c.env.DB, parsed.request, now())
  if (!tokens) throw refuse('invalid_grant')
  c.header('Cache-Control', NO_STORE['Cache-Control'])
  return {
    access_token: tokens.access,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: tokens.refresh,
    scope: scopeText(tokens.scopes),
  }
})
