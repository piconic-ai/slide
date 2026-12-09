import { createHash } from 'node:crypto'
import { drizzle } from 'drizzle-orm/d1'
import { uploadFiles } from '../db/schema'
import server from '../app/routes'
import type { Route } from 'playwright'
import { TEST_ORIGIN } from '../publication/test-support'
const sections = Array.from(
  { length: 24 },
  (_, i) => `<section ${i ? 'hidden' : ''}>Page ${i + 1}</section>`,
).join('')
export const handwritten = `<!doctype html><html><body>${sections}<script>
const current = () => Number(location.hash.slice(1)) || 1
const show = () => document.querySelectorAll('section').forEach((section,i) => section.hidden = current() !== i+1)
addEventListener('hashchange', show)
addEventListener('keydown', event => {
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight')
    location.hash = Math.max(1, Math.min(24, current() + (event.key === 'ArrowLeft' ? -1 : 1)))
})
show()
</script></body></html>`

export async function store(env: Env, id: string, path: string, bytes: Buffer) {
  const key = id + '/' + path
  const digest = createHash('sha256').update(bytes).digest('hex')
  await env.UPLOADS.put(key, bytes)
  await drizzle(env.DB)
    .insert(uploadFiles)
    .values({
      deployment_id: id,
      id: path,
      path,
      size: bytes.length,
      sha256: digest,
      media_type: path.endsWith('.css')
        ? 'text/css'
        : path.endsWith('.js')
          ? 'text/javascript'
          : 'text/html; charset=utf-8',
      object_key: key,
    })
}

export async function serve(route: Route, env: Env, cookie?: string) {
  const request = route.request()
  const url = new URL(request.url())
  if (url.origin !== TEST_ORIGIN && !url.hostname.endsWith('.content.example'))
    return route.abort()
  const headers = await request.allHeaders()
  if (url.origin === TEST_ORIGIN && cookie) headers.cookie = cookie
  if (url.origin === TEST_ORIGIN && request.resourceType() === 'script')
    delete headers.origin
  if (request.isNavigationRequest() && request.frame().parentFrame())
    headers['sec-fetch-dest'] ??= 'iframe'
  const response = await server.fetch(
    new Request(url, {
      headers,
      method: request.method(),
      body: request.postData(),
      redirect: 'manual',
    }),
    env,
  )
  await route.fulfill({
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: Buffer.from(await response.arrayBuffer()),
  })
}
