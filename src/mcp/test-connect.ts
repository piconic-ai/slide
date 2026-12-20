import { routeOf } from '@/zero/shared'
import {
  Client,
  StreamableHTTPClientTransport,
} from '@modelcontextprotocol/client'
import { z } from 'zod'
import { DomUtils, parseDocument } from 'htmlparser2'
import server from '../app/routes'
import { TEST_ORIGIN } from '../publication/test-support'
import { hashToken } from './authorization'
import { DEFAULT_SCOPES, scopeText } from './scope'

export const REDIRECT_URI = 'http://127.0.0.1:3334/callback'
export const VERIFIER = 'v'.repeat(43)

const post = (
  env: Env,
  path: string,
  body: BodyInit,
  headers: Record<string, string>,
) =>
  server.fetch(
    new Request(new URL(path, TEST_ORIGIN), { method: 'POST', headers, body }),
    env,
  )

/** Registers a client as an agent does, and returns its ID. */
export async function registerClient(
  env: Env,
  name = 'Test agent',
  redirectUris: readonly string[] = [REDIRECT_URI],
): Promise<string> {
  const response = await post(
    env,
    routeOf('POST /oauth/register'),
    JSON.stringify({ client_name: name, redirect_uris: redirectUris }),
    { 'Content-Type': 'application/json' },
  )
  return ((await response.json()) as { client_id: string }).client_id
}

/** The fields of an authorization request for the client, with PKCE. */
export async function authorizationFields(
  clientId: string,
  extra: Record<string, string> = {},
): Promise<Record<string, string>> {
  return {
    scope: scopeText(DEFAULT_SCOPES),
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_challenge: await hashToken(VERIFIER),
    code_challenge_method: 'S256',
    state: 'st4te',
    ...extra,
  }
}

/** Opens the consent page and prepares the answer from its hidden fields. */
export async function openConsentForm(
  env: Env,
  cookie: string,
  fields: Record<string, string>,
) {
  const { shown_scope, ...query } = fields
  const page = await server.fetch(
    new Request(
      `${TEST_ORIGIN}${routeOf('GET /oauth/authorize')}?${new URLSearchParams(query)}`,
      {
        headers: { Cookie: cookie },
      },
    ),
    env,
  )
  const html = await page.text()
  const form = DomUtils.findOne(
    (el) =>
      el.name === 'form' &&
      el.attribs.action === routeOf('POST /oauth/authorize'),
    parseDocument(html).children,
  )
  // A rejected GET has no form. Tests can still POST the rejected request.
  const body = form
    ? new URLSearchParams(
        DomUtils.getElementsByTagName('input', form.children)
          .filter((el) => el.attribs.type === 'hidden')
          .map(({ attribs }) => [attribs.name, attribs.value]),
      )
    : new URLSearchParams(query)
  if (shown_scope !== undefined) body.set('shown_scope', shown_scope)
  return {
    html,
    answer(decision: 'allow' | 'deny', origin: string = TEST_ORIGIN) {
      const submitted = new URLSearchParams(body)
      submitted.set('decision', decision)
      return post(env, routeOf('POST /oauth/authorize'), submitted, {
        Cookie: cookie,
        Origin: origin,
      })
    },
  }
}

/** Answers the consent form as the signed-in author; the raw response. */
export async function answerConsent(
  env: Env,
  cookie: string,
  fields: Record<string, string>,
  decision: 'allow' | 'deny' = 'allow',
  origin: string = TEST_ORIGIN,
) {
  return (await openConsentForm(env, cookie, fields)).answer(decision, origin)
}

/** Posts a form to the token endpoint, with no cookie. */
export const requestToken = (env: Env, fields: Record<string, string>) =>
  post(env, routeOf('POST /oauth/token'), new URLSearchParams(fields), {
    'Content-Type': 'application/x-www-form-urlencoded',
  })

export type Tokens = Readonly<{
  access_token: string
  refresh_token: string
  expires_in: number
  token_type: string
  scope: string
}>

/**
 * Connects an agent the whole way: registers it, allows it as the signed-in
 * author, and exchanges the code. Returns the client and its tokens.
 */
export async function connectAgent(
  env: Env,
  cookie: string,
  name?: string,
  scope = scopeText(DEFAULT_SCOPES),
) {
  const clientId = await registerClient(env, name)
  const allowed = await answerConsent(
    env,
    cookie,
    await authorizationFields(clientId, { scope }),
  )
  const code =
    new URL(allowed.headers.get('location') ?? '').searchParams.get('code') ??
    ''
  const response = await requestToken(env, {
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    redirect_uri: REDIRECT_URI,
    code_verifier: VERIFIER,
  })
  return { clientId, tokens: (await response.json()) as Tokens }
}

/** The MCP endpoint, called directly with whatever headers a test sets. */
export const callMcp = (
  env: Env,
  headers: Record<string, string>,
  body: unknown = { jsonrpc: '2.0', id: 1, method: 'tools/list' },
  method = 'POST',
) =>
  server.fetch(
    new Request(new URL(routeOf('ALL /mcp'), TEST_ORIGIN), {
      method,
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    }),
    env,
  )

/** The two ways a client opens: with the 2025 handshake, or without one. */
export const ERAS = ['legacy', { pin: '2026-07-28' }] as const

/**
 * The official MCP client, connected to the Worker in this process with an
 * access token. Its requests are real protocol messages; only the network
 * is left out.
 */
export async function mcpClient(
  env: Env,
  accessToken: string,
  mode: (typeof ERAS)[number] = 'legacy',
): Promise<Client> {
  const client = new Client(
    { name: 'test-client', version: '1.0.0' },
    { versionNegotiation: { mode } },
  )
  await client.connect(
    new StreamableHTTPClientTransport(
      new URL(routeOf('ALL /mcp'), TEST_ORIGIN),
      {
        requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
        fetch: async (input, init) =>
          server.fetch(new Request(input, init), env),
      },
    ),
  )
  return client
}

/** What a tool answered, as the data it carries beside its text. */
export async function callTool(
  client: Client,
  name: string,
  payload: Record<string, unknown>,
) {
  const result = await client.callTool({ name, arguments: { payload } })
  return {
    isError: result.isError === true,
    data: (result.structuredContent ?? {}) as Record<string, unknown>,
  }
}

/** Find the public input variant advertised for this object by tools/list. */
export function objectVariant(inputSchema: unknown, object: string) {
  const property = z.object({
    const: z.unknown().optional(),
    enum: z.array(z.string()).optional(),
  })
  const variant = z.object({
    properties: z.record(z.string(), property),
    required: z.array(z.string()),
  })
  const {
    properties: {
      payload: { anyOf },
    },
  } = z
    .object({
      properties: z.object({ payload: z.object({ anyOf: z.array(variant) }) }),
    })
    .parse(inputSchema)
  const found = anyOf.find(
    (branch) => branch.properties.object?.const === object,
  )
  if (!found)
    throw new Error(`The tool did not advertise a variant for ${object}`)
  return found
}
