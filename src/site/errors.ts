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
import { PLAIN_PAGE_POLICY } from './shell'

const policy = PLAIN_PAGE_POLICY.replace(
  "style-src 'unsafe-inline'",
  "style-src 'self'",
)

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
    'Content-Security-Policy': policy,
  })
}

export const notFound: NotFoundHandler = (c) => errorResponse(c, 'not_found')

/**
 * Deliberate HTTP errors keep their own response, with headers set before the
 * throw. Anything else is logged with a bounded message and shown as a 500
 * that reveals nothing about the cause.
 */
export const onError: ErrorHandler = (error, c) => {
  if (error instanceof HTTPException) {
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
