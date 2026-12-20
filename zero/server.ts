import { createFactory } from 'hono/factory'

/**
 * Every route handler is defined with this (#1505), so `c.env` is typed
 * without type arguments at each route. Middleware passed before the handler
 * adds its own variables, such as the owner.
 */
export const { defineHandler } = createFactory<{ Bindings: Env }>()
