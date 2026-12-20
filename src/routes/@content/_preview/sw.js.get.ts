import { WORKER_ASSET_PATH } from '../../../offline/limits'
import {
  builtFile,
  defineHandler,
} from '../../../preview/content-shared-routes'

export default defineHandler(async (c) => {
  const source = await builtFile(c, WORKER_ASSET_PATH)
  if (source === null) return c.text('Not found', 404)
  return c.body(source, 200, {
    'Content-Type': 'text/javascript; charset=utf-8',
    // The worker may control the whole origin, not just `_preview/`.
    'Service-Worker-Allowed': '/',
    // A worker is looked for anew at least once a day; it is not kept longer.
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    // The worker asks this origin and nothing else.
    'Content-Security-Policy': "default-src 'none'; connect-src 'self'",
  })
})
