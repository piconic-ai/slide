import { createFactory } from 'hono/factory'

/**
 * Every route handler is defined with this (#1505), so `c.env` is typed
 * without type arguments at each route. Middleware passed before the handler
 * adds its own variables, such as the owner.
 *
 * Conventions (checked by scripts/file-routes.test.mjs and
 * scripts/route-handlers.test.mjs where a check exists):
 * - Only routes read this file; the browser-safe foundation is zero/shared.ts.
 *   A file whose app has variables the common Env lacks (`c.set`) takes its
 *   `defineHandler` from `createFactory<ThatEnv>()`, not from type arguments.
 * - Middleware (`requireOwner`, `ownOrigin`, `jsonOnly`, `formOnly`,
 *   `csrf()`) goes inside `defineHandler(...)` before the handler;
 *   `requireOwner` types `c.get('owner')`.
 * - Path values: `param: z.object({ name: z.string() })`, read from the
 *   handler's second argument.
 * - JSON responses: `response: z.strictObject(...)` with no transform,
 *   default or coerce; other 2xx statuses via `c.status()`. A response that
 *   does not match fails with 500 in production too. Error JSON is thrown as
 *   `new HTTPException(404, { res: c.json(body, 404) })`. HTML, redirects and
 *   files take no `response`.
 * - A `json`, `query` or `form` schema makes a failure answer 400
 *   `{ error: 'Validation failed', issues }`; a route whose client reads the
 *   old body, or which answers failures with HTML or a redirect, validates
 *   inside the handler instead.
 */
export const { defineHandler } = createFactory<{ Bindings: Env }>()
