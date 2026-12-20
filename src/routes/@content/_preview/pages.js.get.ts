import { pageScript } from '../../../pages/script'
import {
  defineHandler,
  viewerOrigin,
} from '../../../preview/content-shared-routes'

// The same for every reader and every version, and holds nothing private.
export default defineHandler((c) =>
  c.body(pageScript(viewerOrigin(c)), 200, {
    'Content-Type': 'text/javascript; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
  }),
)
