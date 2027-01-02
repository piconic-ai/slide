/** @jsxImportSource hono/jsx */
import { Poster } from '@/components/Poster'
import { defineHandler } from '@/zero/server'
import { HTTPException } from 'hono/http-exception'
import { z } from 'zod'
import { afterAnswer } from '../../../app/after-answer'
import { currentOwner } from '../../../auth/owner-middleware'
import { listPosters } from '../../../site/home-gatherings-store'
import { postersInLanguage } from '../../../site/home-render-routes'
import { parsePosterPage, titlesLang } from '../../../site/home-more-query'
import { HOME_POSTERS_STEP } from '../../../site/home-posters'

/**
 * The posters "show more" adds after those on the top page (F44-AC39), drawn as
 * they stand there: a poster has nothing for a script to do. They come without
 * the slides of the people the reader muted or blocked (F44-AC50). Every
 * visitor who is not signed in gets the same, so a shared cache may keep it for
 * a minute. A reader's own answer does not say no-store, for which Chrome would
 * give up the page that asked (F53-AC11).
 */
export default defineHandler({
  response: z.strictObject({
    html: z.string(),
    next: z.strictObject({ at: z.number(), key: z.string() }).nullable(),
  }),
})(async (c) => {
  const after = parsePosterPage(c.req.query())
  if (!after)
    throw new HTTPException(400, { res: c.json({ error: 'bad page' }, 400) })
  const viewer =
    (await currentOwner(c, { allowSuspended: true }))?.userId ?? null
  c.header(
    'Cache-Control',
    viewer === null ? 'public, max-age=60' : 'private, no-cache',
  )
  c.header('Vary', 'Cookie', { append: true })
  const { posters, next } = await listPosters(c.env.DB, viewer, {
    limit: HOME_POSTERS_STEP,
    after,
  })
  const lang = titlesLang(c.req.query())
  const shown = lang
    ? await postersInLanguage(c.env, afterAnswer(c), posters, lang)
    : posters
  const html = shown.map((poster) =>
    String(<Poster poster={poster} place="half" />),
  )
  return { html: html.join(''), next }
})
