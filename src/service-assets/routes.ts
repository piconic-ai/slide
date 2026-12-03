const prefix = '/components/assets/'
const immutableFile =
  /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+(?:-[A-Za-z0-9_-]{8}\.js|\.[a-f0-9]{20}\.css)$/u

/** Current files are served by Static Assets. Only a miss reaches this entrypoint. */
export default {
  async fetch(request: Request, env: { ARCHIVE: R2Bucket }) {
    const { pathname } = new URL(request.url)
    const name = pathname.slice(prefix.length)
    if (
      !pathname.startsWith(prefix) ||
      !immutableFile.test(name) ||
      !['GET', 'HEAD'].includes(request.method)
    )
      return new Response(null, { status: 404 })
    const object =
      request.method === 'HEAD'
        ? await env.ARCHIVE.head(name)
        : await env.ARCHIVE.get(name)
    if (!object) return new Response(null, { status: 404 })
    const headers = new Headers({
      'Content-Type': name.endsWith('.css')
        ? 'text/css; charset=utf-8'
        : 'text/javascript; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      ETag: object.httpEtag,
    })
    if (request.headers.get('If-None-Match') === object.httpEtag)
      return new Response(null, { status: 304, headers })
    return new Response(
      'body' in object ? (object as R2ObjectBody).body : null,
      { headers },
    )
  },
}
