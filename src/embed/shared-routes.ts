import { createFactory } from 'hono/factory'

export type EmbedEnv = {
  Bindings: Env
  Variables: { framedByAnyone?: boolean }
}

// The handler sets framedByAnyone for the site headers middleware.
export const { defineHandler } = createFactory<EmbedEnv>()
