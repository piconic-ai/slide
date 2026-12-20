import { routeOf } from '@/zero/shared'
import { defineHandler } from '@/zero/server'
import { externalDocumentKey } from '../../communities/external-document'
import { parseExternalSharePath } from '../../external-slides/share-path'

// The source owns the viewer query, so the footer changes language on /view.
export default defineHandler((c) => {
  const to = c.req.query('to')
  if (!to || !to.startsWith('/') || to.startsWith('//')) return c.notFound()
  const target = URL.parse(to, c.req.url)
  if (!target || target.origin !== new URL(c.req.url).origin)
    return c.notFound()
  const prefix = routeOf('GET /view') + '/'
  const path = target.pathname + target.search
  return (target.pathname.startsWith(prefix) &&
    externalDocumentKey(path.slice(prefix.length))) ||
    parseExternalSharePath(target.pathname, target.search)
    ? c.redirect(path)
    : c.notFound()
})
