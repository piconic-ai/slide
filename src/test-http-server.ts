import { once } from 'node:events'
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'

/** The request's body, or null when the browser closed while sending it. */
async function bodyOf(
  incoming: IncomingMessage,
): Promise<ReturnType<typeof Buffer.concat> | null> {
  const chunks: Buffer[] = []
  try {
    for await (const chunk of incoming) chunks.push(chunk as Buffer)
  } catch (error) {
    if (incoming.destroyed) return null
    throw error
  }
  return Buffer.concat(chunks)
}

async function requestOf(incoming: IncomingMessage) {
  const body = await bodyOf(incoming)
  if (body === null) return null
  const headers = new Headers()
  for (const [name, value] of Object.entries(incoming.headers))
    if (typeof value === 'string') headers.set(name, value)
  const method = incoming.method ?? 'GET'
  return new Request(`http://${incoming.headers.host}${incoming.url ?? '/'}`, {
    method,
    headers,
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
    redirect: 'manual',
  })
}

export type TestServer = Readonly<{
  origin: string
  port: number
  close(): Promise<void>
}>

/**
 * A real HTTP server on this machine, for what does not go through Playwright's
 * routes: downloads, a Service Worker's own requests, and a chosen file, which
 * WebKit leaves out of them. Null for an answer breaks the connection.
 *
 * Close it after the browser and before the platform. It waits for the answers
 * that are still being made: one that loses the platform fails with nobody to
 * hear of it, and so does the whole run (#1592). What went wrong with an answer
 * that somebody waited for is thrown there.
 */
export async function serveHttp(
  answer: (request: Request) => Response | null | Promise<Response | null>,
): Promise<TestServer> {
  const answering = new Set<Promise<void>>()
  const errors: unknown[] = []

  async function respond(incoming: IncomingMessage, outgoing: ServerResponse) {
    const request = await requestOf(incoming)
    if (!request) return
    const response = await answer(request)
    if (response === null) {
      incoming.socket.destroy()
      return
    }
    const body = Buffer.from(await response.arrayBuffer())
    const headers: Record<string, string | string[]> = Object.fromEntries(
      response.headers,
    )
    const cookies = response.headers.getSetCookie()
    if (cookies.length) headers['set-cookie'] = cookies
    outgoing.writeHead(response.status, headers)
    outgoing.end(body)
  }

  const http = createServer((incoming, outgoing) => {
    const pending = respond(incoming, outgoing).catch((error: unknown) => {
      if (incoming.socket.destroyed || outgoing.destroyed) return
      errors.push(error)
      outgoing.writeHead(500)
      outgoing.end(error instanceof Error ? error.message : String(error))
    })
    answering.add(pending)
    void pending.then(() => answering.delete(pending))
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const address = http.address()
  if (!address || typeof address === 'string')
    throw new Error('Missing TCP address')
  const { port } = address
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    async close() {
      http.closeAllConnections()
      await new Promise<void>((resolve) => http.close(() => resolve()))
      await Promise.allSettled(answering)
      if (errors.length) throw errors[0]
    },
  }
}
