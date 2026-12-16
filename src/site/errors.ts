import type { Context, ErrorHandler, NotFoundHandler } from 'hono'
import { HTTPException } from 'hono/http-exception'
import {
  errorJson,
  errorContent,
  errorStatus,
  loggedPath,
  type ErrorKind,
} from './error-pages'
import { langOf } from './lang'
import { servicePage } from './service-page'
import { SERVICE_PAGE_POLICY } from './shell'

export async function errorResponse(
  c: Context,
  kind: ErrorKind,
  languageSwitchUrl?: URL,
) {
  const status = errorStatus(kind)
  const common = { 'Cache-Control': 'no-store' }
  if (c.req.path.startsWith('/api/'))
    return c.json(errorJson(kind), status, common)
  const { title, body } = errorContent(kind, langOf(c))
  const page = await servicePage(c, title, body, 'narrow', {
    languageSwitchUrl,
  })
  return c.html(page, status, {
    ...common,
    'Content-Security-Policy': SERVICE_PAGE_POLICY,
  })
}

export const notFound: NotFoundHandler = (c) => errorResponse(c, 'not_found')

/**
 * Whether an error is the server's fault. A deliberate HTTP error below 500
 * answers the request as intended; a 5xx one, such as a response that fails
 * its schema, is still a fault.
 */
export const isServerFault = (error: Error) =>
  !(error instanceof HTTPException) || error.status >= 500

/**
 * Deliberate HTTP errors keep their own response, with headers set before the
 * throw; a 5xx one is logged with its cause bounded. Anything else is logged
 * with a bounded message and shown as a 500 that reveals nothing about the
 * cause.
 */
export const onError: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) {
    if (isServerFault(error))
      console.error(
        JSON.stringify({
          event: 'server_http_error',
          path: loggedPath(c.req.path),
          status: error.status,
          message: error.message.slice(0, 200),
          // defineHandler puts the schema issues here; they hold no values.
          cause: (error.cause instanceof Error
            ? error.cause.message
            : JSON.stringify(error.cause ?? null)
          ).slice(0, 500),
        }),
      )
    const response = error.getResponse()
    return c.newResponse(response.body, response)
  }
  console.error(
    JSON.stringify({
      event: 'unhandled_error',
      path: loggedPath(c.req.path),
      name: error.name,
      message: error.message.slice(0, 200),
      // A failed D1 query carries the reason in its cause, not its message.
      ...(error.cause instanceof Error
        ? { cause: error.cause.message.slice(0, 200) }
        : {}),
    }),
  )
  return errorResponse(c, 'server_error')
}
