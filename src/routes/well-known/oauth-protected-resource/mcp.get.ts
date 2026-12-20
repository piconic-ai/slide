import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { resourceMetadata } from '../../../mcp/oauth-metadata'
import { METADATA_CACHE } from '../../../mcp/oauth-shared-routes'

export default defineHandler({
  response: z.strictObject({
    resource: z.string(),
    authorization_servers: z.array(z.string()),
    bearer_methods_supported: z.array(z.string()),
    scopes_supported: z.array(z.string()).readonly(),
  }),
})((c) => {
  c.header('Cache-Control', METADATA_CACHE)
  return resourceMetadata(c.env.PUBLIC_ORIGIN)
})
