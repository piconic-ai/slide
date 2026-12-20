import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { serverMetadata } from '../../mcp/oauth-metadata'
import { METADATA_CACHE } from '../../mcp/oauth-shared-routes'

export default defineHandler({
  response: z.strictObject({
    issuer: z.string(),
    authorization_endpoint: z.string(),
    token_endpoint: z.string(),
    registration_endpoint: z.string(),
    response_types_supported: z.array(z.string()),
    grant_types_supported: z.array(z.string()),
    code_challenge_methods_supported: z.array(z.string()),
    token_endpoint_auth_methods_supported: z.array(z.string()),
    scopes_supported: z.array(z.string()).readonly(),
    authorization_response_iss_parameter_supported: z.boolean(),
  }),
})((c) => {
  c.header('Cache-Control', METADATA_CACHE)
  return serverMetadata(c.env.PUBLIC_ORIGIN)
})
