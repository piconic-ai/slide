import { CLIENT_ASSET_PATH } from '../../../offline/limits'
import {
  builtFile,
  defineHandler,
} from '../../../preview/content-shared-routes'

export default defineHandler(async (c) => {
  const source = await builtFile(c, CLIENT_ASSET_PATH)
  if (source === null) return c.text('Not found', 404)
  return c.body(source, 200, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
})
