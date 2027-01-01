import type { Context } from 'hono'
import { defineHandler } from '@/zero/server'
import { z } from 'zod'
import {
  faceCacheControl,
  facePictureUrl,
  isUserId,
  type FaceFacts,
  type FaceSource,
} from '../../profile/face'
import { gravatarHash, isFresh } from '../../profile/gravatar'
import { fetchGravatar } from '../../profile/gravatar-client'
import {
  keepGravatar,
  readCachedGravatar,
  type CachedGravatar,
} from '../../profile/gravatar-store'
import { serveFacePicture } from '../../profile/face-picture-store'
import { faceSizeOf, type FaceSize } from '../../profile/face-size'
import { cachedEntrypointsOf } from '../../app/cached-entrypoints'
import { servedPictureType } from '../../profile/picture-policy'
import {
  markGravatarAsked,
  readEmail,
  readFaceFacts,
} from '../../profile/store'

/**
 * What every answer says: a picture is an image and nothing else. How long
 * it may be kept depends on the address it was asked for (`faceCacheControl`).
 */
const IMAGE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
} as const

/** A picture to serve, and the face it is the picture of. */
type Served = Readonly<{
  body: BodyInit
  contentType: string
  source: FaceSource
  /** The edge cache's answer (`HIT`, `MISS`), or `none` when it was not asked. */
  edgeCache: string
}>

/** A person with no picture, and a name that names nobody, answer the same. */
const noPicture = () =>
  new Response(null, {
    status: 404,
    headers: {
      ...IMAGE_HEADERS,
      'Cache-Control': faceCacheControl('', null, 0),
    },
  })

const fromKept = (kept: CachedGravatar): Served | null =>
  kept.picture
    ? {
        body: kept.picture.body,
        contentType: kept.picture.contentType,
        source: { kind: 'gravatar', at: kept.kept.at },
        edgeCache: 'none',
      }
    : null

/**
 * What stands in while Gravatar does not answer: the answer kept for the
 * size asked for, however old, or for the small size with none kept yet
 * (kept before small copies were), the large one rather than none.
 */
async function keptInOutage(
  bucket: R2Bucket,
  userId: string,
  kept: CachedGravatar | null,
  size: FaceSize,
): Promise<Served | null> {
  if (kept) return fromKept(kept)
  if (size !== 'small') return null
  const large = await readCachedGravatar(bucket, userId, 'large')
  return large ? fromKept(large) : null
}

/**
 * The person's Gravatar picture at the size asked for, or null where there
 * is none. An answer kept within its time is used as it is. Otherwise
 * Gravatar is asked for both sizes at once, with the hash of the address
 * and nothing else, and what it said is kept, with the time it was asked
 * noted in D1 for the picture's address: one time for both copies, so the
 * version in the address names either. When it cannot be reached, a picture
 * kept earlier is used rather than none, the large one where no small one
 * was kept.
 */
async function gravatarFace(
  env: Env,
  userId: string,
  notedAt: number | null,
  size: FaceSize,
): Promise<Served | null> {
  const now = Math.floor(Date.now() / 1000)
  const kept = await readCachedGravatar(env.UPLOADS, userId, size)
  if (kept && isFresh(kept.kept, now)) {
    // A time D1 missed (an answer kept before it noted times) is noted now,
    // from the large copy only: two copies kept a second apart (two requests
    // that asked Gravatar at once) would otherwise move it back and forth.
    if (size === 'large' && kept.kept.at !== notedAt)
      await markGravatarAsked(env.DB, userId, kept.kept)
    return fromKept(kept)
  }
  const email = await readEmail(env.DB, userId)
  if (!email) return null
  const hash = await gravatarHash(email)
  const [large, small] = await Promise.all([
    fetchGravatar(hash, fetch, 'large'),
    fetchGravatar(hash, fetch, 'small'),
  ])
  if (large.kind === 'unreachable' || small.kind === 'unreachable')
    return keptInOutage(env.UPLOADS, userId, kept, size)
  // There is a picture as long as one of them comes, and it stands for the other: a
  // page that was told of a picture finds one at either size.
  const both = {
    large: large.kind === 'image' ? large : small,
    small: small.kind === 'image' ? small : large,
  }
  await keepGravatar(env.UPLOADS, userId, both.large, now, 'large')
  await keepGravatar(env.UPLOADS, userId, both.small, now, 'small')
  await markGravatarAsked(env.DB, userId, { kind: both.large.kind, at: now })
  const answer = both[size]
  return answer.kind === 'image'
    ? {
        body: answer.bytes as BodyInit,
        contentType: answer.contentType,
        source: { kind: 'gravatar', at: now },
        edgeCache: 'none',
      }
    : null
}

/** The cached entrypoint, or undefined where there is none (as in tests). */
const cachedPictures = (c: Context) => {
  try {
    return cachedEntrypointsOf(c.executionCtx as unknown as ExecutionContext)
      .FacePictures
  } catch {
    return undefined
  }
}

/**
 * The picture the person uploaded, or null when its object is not there.
 * D1 has already said which upload is current, so the bytes come from the
 * internal cache under that upload's own key. Without the cached entrypoint
 * the object is read each time.
 */
async function uploadedFace(
  env: Env,
  pictures: ReturnType<typeof cachedPictures>,
  userId: string,
  at: number,
  size: FaceSize,
): Promise<Served | null> {
  const internal = new Request(facePictureUrl(userId, at, size))
  const stored = await (pictures
    ? pictures.fetch(internal)
    : serveFacePicture(env.UPLOADS, internal))
  if (!stored.ok) {
    await stored.body?.cancel()
    return null
  }
  return {
    body: stored.body ?? '',
    contentType: servedPictureType(
      stored.headers.get('Content-Type') ?? undefined,
    ),
    source: { kind: 'uploaded', at },
    edgeCache: stored.headers.get('Cf-Cache-Status') ?? 'none',
  }
}

/**
 * The person's face, in the order D-31 sets: the uploaded picture, else the
 * Gravatar picture unless they turned it off, else none. An uploaded row
 * whose object is missing goes on to the next.
 */
async function servedFace(
  env: Env,
  pictures: ReturnType<typeof cachedPictures>,
  userId: string,
  facts: FaceFacts,
  size: FaceSize,
): Promise<Served | null> {
  const uploaded =
    facts.uploadedAt === null
      ? null
      : await uploadedFace(env, pictures, userId, facts.uploadedAt, size)
  if (uploaded) return uploaded
  return facts.useGravatar
    ? gravatarFace(env, userId, facts.gravatarAt, size)
    : null
}

/**
 * A person's picture, by their id (F28-AC49): the one they uploaded when
 * there is one, else their Gravatar picture unless they turned it off, else
 * none (404), which the page shows as their initial. The id is the
 * service's own; the address it was made from is never in the path, the
 * answer or the headers. The `v` in the address is the face's version
 * (`facePath`); only a picture asked for under its own version is kept long.
 * `s=96` asks for the small copy (`smallFacePath`): the 96 by 96 copy of an
 * upload, or the picture itself where the upload has none, and Gravatar's
 * picture at 96.
 */
export default defineHandler({ param: z.object({ userId: z.string() }) })(
  async (c, { param }) => {
    const userId = param.userId
    if (!isUserId(userId)) return noPicture()
    const facts = await readFaceFacts(c.env.DB, userId)
    const served = facts
      ? await servedFace(
          c.env,
          cachedPictures(c),
          userId,
          facts,
          faceSizeOf(c.req.query('s')),
        )
      : null
    if (!served) return noPicture()
    return new Response(served.body, {
      headers: {
        ...IMAGE_HEADERS,
        'Content-Type': served.contentType,
        // Shows whether the bytes came from the edge cache, for operators.
        'X-Content-Cache': served.edgeCache,
        'Cache-Control': faceCacheControl(
          c.req.query('v'),
          served.source,
          Math.floor(Date.now() / 1000),
        ),
      },
    })
  },
)
