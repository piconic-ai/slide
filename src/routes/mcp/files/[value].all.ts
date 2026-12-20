import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import type { Context } from 'hono'
import { authSecret } from '../../../auth/auth-store'
import { readVersionFile } from '../../../exports/deck-export-store'
import { downloadHeaders } from '../../../exports/download-headers'
import { readVersionObject } from '../../../exports/zip-source-store'
import { withinLimit } from '../../../site/rate-limit-middleware'
import { RETRY_AFTER_SECONDS } from '../../../site/rate-limit-policy'
import { readLiveGrant } from '../../../mcp/access-store'
import { fileUrlKey, openFileUrl } from '../../../mcp/file-url'
import { mayAct } from '../../../mcp/may-act-store'
import { canExport } from '../../../mcp/scope'

const now = () => Math.floor(Date.now() / 1000)

const NO_STORE = { 'Cache-Control': 'no-store' }

const gone = () => new Response(null, { status: 404, headers: NO_STORE })

type C = Context<{ Bindings: Env }>

async function serve(c: C, value: string): Promise<Response> {
  if (c.req.method !== 'GET')
    return c.body(null, 405, { ...NO_STORE, Allow: 'GET' })
  // One request a file, so the budget is the one uploads have.
  if (!(await withinLimit(c.env, 'uploads', c.req.raw)))
    return c.body(null, 429, {
      ...NO_STORE,
      'Retry-After': String(RETRY_AFTER_SECONDS),
    })
  const secret = authSecret(c.env)
  if (!secret) return gone()
  const at = now()
  const opened = await openFileUrl(await fileUrlKey(secret), value, at)
  if (opened.kind === 'invalid') return gone()
  if (opened.kind === 'expired')
    return c.json(
      {
        error: 'expired',
        message:
          'This address has run out (they last an hour). Call get with object "slide_files" again for new ones.',
      },
      410,
      NO_STORE,
    )
  const { claims } = opened
  // The connection must still be there and allowed to read data out, and
  // its author still allowed to act: ending the connection or suspending
  // the author stops every address already made.
  const grant = await readLiveGrant(c.env.DB, claims.grantId, at)
  if (!grant || !canExport(grant.scopes)) return gone()
  if (!(await mayAct(c.env.DB, grant.ownerUserId))) return gone()
  // The author is the grant's, whatever else the value says: a file of
  // another author's is no row.
  const file = await readVersionFile(c.env.DB, {
    ownerUserId: grant.ownerUserId,
    deploymentId: claims.deploymentId,
    fileId: claims.fileId,
  })
  if (!file) return gone()
  const object = await readVersionObject(
    c.env.UPLOADS,
    claims.deploymentId,
    file.objectKey,
  )
  if (!object) return gone()
  return new Response(object.body, {
    // Never the type it was put up with: a page of the author's own must
    // not be shown as a page of this service.
    headers: downloadHeaders({
      contentType: 'application/octet-stream',
      fileName: 'file',
      length: object.size,
    }),
  })
}

export default defineHandler({ param: z.object({ value: z.string() }) })(async (
  c,
  { param },
) => {
  try {
    return await serve(c, param.value)
  } catch (error) {
    // The app's own error handler would name the path, and the path is the
    // credential. This names the kind of error only.
    console.error(
      JSON.stringify({
        event: 'export_file_error',
        name: error instanceof Error ? error.name : 'unknown',
      }),
    )
    return c.body(null, 500, NO_STORE)
  }
})
