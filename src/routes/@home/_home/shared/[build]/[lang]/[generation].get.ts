import { defineHandler } from '@/zero/server'
import { routeOf } from '@/zero/shared'
import { z } from 'zod'
import { isLang } from '../../../../../../site/i18n'
import { readHomeGeneration } from '../../../../../../site/home-generation-store'
import { renderHome } from '../../../../../../site/home-render-routes'

export default defineHandler({
  param: z.object({
    build: z.string(),
    lang: z.string(),
    generation: z.string(),
  }),
})(async (c, { param }) => {
  const { build, lang, generation } = param
  if (
    build !== c.env.WORKER_VERSION?.id ||
    !isLang(lang) ||
    !/^\d+-[0-9a-f]{32}$/.test(generation)
  )
    return c.body(null, 404, { 'Cache-Control': 'no-store' })
  const { body, headers } = await renderHome(
    c,
    lang,
    new URL(routeOf('GET /'), c.env.PUBLIC_ORIGIN),
    false,
    null,
  )
  // The gateway read the requested generation before this invocation. The
  // final primary read covers every list and citation query used in the HTML.
  if (
    headers.has('Set-Cookie') ||
    (await readHomeGeneration(c.env.DB)) !== generation
  )
    return c.body(null, 409, { 'Cache-Control': 'no-store' })
  headers.set('Cache-Control', 'public, max-age=86400')
  return new Response(body(), { headers })
})
