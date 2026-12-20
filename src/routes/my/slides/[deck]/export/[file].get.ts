import { routeOf } from '@/zero/shared'
import { recordFrom } from '../../../../../metrics/record-routes'
import type { ExportKind } from '../../../../../metrics/events'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import { readArticle } from '../../../../../articles/store'
import type { Owner } from '../../../../../auth/owner-session'
import { waitUntilOf } from '../../../../../feeds/reader-routes'
import { langOf } from '../../../../../site/lang'
import { privatePage } from '../../../../../site/private-page-routes'
import { readExportDeck } from '../../../../../exports/slide-rows-store'
import type { SlideSummary } from '../../../../../exports/slide-rows'
import { articleMarkdown } from '../../../../../exports/article-text'
import {
  readSlideInfo,
  readVersionFiles,
} from '../../../../../exports/deck-export-store'
import { downloadHeaders } from '../../../../../exports/download-headers'
import {
  exportRefusalBody,
  exportRefusalTitle,
  type ExportRefusal,
} from '../../../../../exports/export-pages'
import { acquireZipLease } from '../../../../../exports/lease-store'
import { jsonText } from '../../../../../exports/slide-info'
import { versionZip } from '../../../../../exports/zip-source-store'
import { zipFileName } from '../../../../../exports/zip-name'
import {
  ownerOf,
  ExportContext,
  slideNotFound,
  now,
} from '../../../../../exports/export-shared-routes'

/** The files a slide offers, as the last segment of their address. */
const SLIDE_FILES = [
  'published.zip',
  'prepared.zip',
  'article.md',
  'slide.json',
] as const

type SlideFile = (typeof SLIDE_FILES)[number]

const slideFileOf = (name: string): SlideFile | null =>
  SLIDE_FILES.find((file) => file === name) ?? null

const REFUSAL_STATUS = { busy: 429, too_large: 413, unavailable: 503 } as const

function refusal(
  c: ExportContext,
  kind: ExportRefusal,
  back: string,
  retryAfter?: number,
) {
  const lang = langOf(c)
  if (retryAfter !== undefined) c.header('Retry-After', String(retryAfter))
  return privatePage(
    c,
    exportRefusalTitle(lang, kind),
    exportRefusalBody(lang, kind, back),
    REFUSAL_STATUS[kind],
  )
}

async function zipOf(
  c: ExportContext,
  owner: Owner,
  deck: SlideSummary,
  role: 'published' | 'prepared',
) {
  const version = deck.versions[role]
  if (!version) return slideNotFound(c)
  const back = routeOf('GET /my/slides/:deck', { params: { deck: deck.slug } })
  const read = await readVersionFiles(c.env.DB, {
    ownerUserId: owner.userId,
    deckId: deck.id,
    version,
  })
  if (read.kind === 'missing') return slideNotFound(c)
  // A HEAD asks for the headers only: no stream is read, so none would give
  // the lease back.
  if (c.req.method === 'HEAD')
    return new Response(null, {
      headers: downloadHeaders({
        contentType: 'application/zip',
        fileName: zipFileName({
          slug: deck.slug,
          deploymentId: version.deploymentId,
          readyAt: version.readyAt,
        }),
      }),
    })
  const lease = await acquireZipLease(c.env.UPLOADS, owner.userId, now())
  if (lease.kind === 'invalid_user') return refusal(c, 'unavailable', back)
  if (lease.kind === 'busy') return refusal(c, 'busy', back, lease.retryAfter)
  const release = () => lease.release().catch(() => undefined)
  const waitUntil = waitUntilOf(c)
  const zip = versionZip(c.env.UPLOADS, read, () => {
    // The stream is done or gone; the request may end before R2 answers, so
    // the release is handed to the runtime to finish.
    const released = release()
    if (waitUntil) waitUntil(released)
  })
  if (zip.kind !== 'zip') {
    await release()
    return refusal(c, zip.kind, back)
  }
  return new Response(zip.stream, {
    headers: downloadHeaders({
      contentType: 'application/zip',
      fileName: zipFileName({
        slug: deck.slug,
        deploymentId: version.deploymentId,
        readyAt: version.readyAt,
      }),
      length: zip.length,
    }),
  })
}

async function articleOf(c: ExportContext, deck: SlideSummary) {
  const article = await readArticle(c.env.DB, deck.id)
  if (!article) return slideNotFound(c)
  return new Response(articleMarkdown(article), {
    headers: downloadHeaders({
      contentType: 'text/markdown; charset=utf-8',
      fileName: `${deck.slug}.md`,
    }),
  })
}

async function infoOf(c: ExportContext, owner: Owner, deck: SlideSummary) {
  const info = await readSlideInfo(c.env.DB, {
    ownerUserId: owner.userId,
    deck,
    origin: c.env.PUBLIC_ORIGIN,
    now: now(),
  })
  return new Response(jsonText(info), {
    headers: downloadHeaders({
      contentType: 'application/json; charset=utf-8',
      fileName: `${deck.slug}.json`,
    }),
  })
}

export default defineHandler({
  param: z.object({ deck: z.string(), file: z.string() }),
})(async (c, { param }) => {
  const file = slideFileOf(param.file)
  const owner = await ownerOf(c)
  if (owner instanceof Response) return owner
  const deck = await readExportDeck(c.env.DB, owner.userId, param.deck)
  if (!deck || file === null) return slideNotFound(c)
  const answered = (what: ExportKind, response: Response | Promise<Response>) =>
    Promise.resolve(response).then((made) => {
      // A HEAD reads nothing out, so it is no download.
      if (made.ok && c.req.method === 'GET')
        recordFrom(c, { name: 'export_downloaded', what })
      return made
    })
  switch (file) {
    case 'published.zip':
      return answered('slide', zipOf(c, owner, deck, 'published'))
    case 'prepared.zip':
      return answered('slide', zipOf(c, owner, deck, 'prepared'))
    case 'article.md':
      return answered('article', articleOf(c, deck))
    case 'slide.json':
      return answered('info', infoOf(c, owner, deck))
  }
})
