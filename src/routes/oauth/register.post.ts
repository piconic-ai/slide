import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { HTTPException } from 'hono/http-exception'
import { withinLimit } from '../../site/rate-limit-middleware'
import { RETRY_AFTER_SECONDS } from '../../site/rate-limit-policy'
import { readBounded } from '../../uploads/api-shared-routes'
import {
  MAX_REGISTRATION_BYTES,
  parseClientRegistration,
} from '../../mcp/client-registration'
import { insertClient } from '../../mcp/oauth-store'
import { NO_STORE, now } from '../../mcp/oauth-shared-routes'

/** A JSON object from a request body of bounded size, or null. */
async function readJson(request: Request, maximum: number): Promise<unknown> {
  try {
    const bytes = await readBounded(request, maximum)
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch (error) {
    if (error instanceof HTTPException || error instanceof SyntaxError)
      return null
    throw error
  }
}

export default defineHandler({
  response: z.strictObject({
    client_id: z.string(),
    client_id_issued_at: z.number().int(),
    client_name: z.string(),
    redirect_uris: z.array(z.string()).readonly(),
    token_endpoint_auth_method: z.string(),
    grant_types: z.array(z.string()),
    response_types: z.array(z.string()),
  }),
})(async (c) => {
  // Anyone may register, and each registration writes a row.
  if (!(await withinLimit(c.env, 'auth', c.req.raw)))
    throw new HTTPException(429, {
      res: c.json({ error: 'rate_limited' }, 429, {
        ...NO_STORE,
        'Retry-After': String(RETRY_AFTER_SECONDS),
      }),
    })
  const parsed = parseClientRegistration(
    await readJson(c.req.raw, MAX_REGISTRATION_BYTES),
  )
  if (!parsed.ok)
    throw new HTTPException(400, {
      res: c.json(
        { error: parsed.error, error_description: parsed.description },
        400,
        NO_STORE,
      ),
    })
  const id = `mcp_${crypto.randomUUID()}`
  const issuedAt = now()
  if (!(await insertClient(c.env.DB, { id, ...parsed.client }, issuedAt))) {
    const busy = c.json(
      {
        error: 'temporarily_unavailable',
        error_description:
          'Too many clients are waiting to connect; retry later',
      },
      503,
      { ...NO_STORE, 'Retry-After': String(RETRY_AFTER_SECONDS) },
    )
    // Returned, not thrown: a full registration queue is expected load, so
    // onError must not log it or count it as an error screen.
    return new Response(busy.body, busy)
  }
  c.status(201)
  c.header('Cache-Control', NO_STORE['Cache-Control'])
  return {
    client_id: id,
    client_id_issued_at: issuedAt,
    client_name: parsed.client.name,
    redirect_uris: parsed.client.redirectUris,
    token_endpoint_auth_method: 'none',
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
  }
})
