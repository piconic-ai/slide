import { WorkerEntrypoint } from 'cloudflare:workers'
import server from './routes'
import { anonymousHome } from '../site/home-cache-routes'
import { takeTranslatedCoverShot } from '../covers/translated-image-shot-routes'
import { takeCoverShot } from '../covers/serve-routes'
import { takeSmallCover } from '../covers/small-cover-routes'
import { cachedEntrypointsOf } from './cached-entrypoints'
import { serveFacePicture } from '../profile/face-picture-store'
import { serveStoredFile } from '../preview/stored-file-store'

/**
 * Stored bytes behind Workers Cache. Only the gateway in src/app/routes.tsx calls it,
 * through ctx.exports after authorizing the request; a named entrypoint has
 * no route of its own, so readers cannot reach it.
 */
export class ContentFiles extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return serveStoredFile(this.env.UPLOADS, request)
  }
}

/**
 * Generated covers behind Workers Cache. Only the cover route calls it,
 * through ctx.exports after checking that the deployment is public.
 */
export class CoverShots extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return takeCoverShot(this.env, request)
  }
}

export class TranslatedCoverShots extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return takeTranslatedCoverShot(this.env, request, (work) =>
      this.ctx.waitUntil(work),
    )
  }
}

/**
 * Covers made small behind Workers Cache; the binding that makes them keeps
 * nothing. Only the route of small covers calls it, through ctx.exports after
 * checking that the deployment is public.
 */
export class SmallCovers extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return takeSmallCover(
      this.env,
      cachedEntrypointsOf(this.ctx),
      request,
      (work) => this.ctx.waitUntil(work),
    )
  }
}

/**
 * Uploaded profile pictures behind Workers Cache. Only the avatar route
 * calls it, through ctx.exports after reading D1 for the current upload.
 */
export class FacePictures extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return serveFacePicture(this.env.UPLOADS, request)
  }
}

/** Anonymous top HTML is accessible only after the public gateway selects its generation. */
export class AnonymousHome extends WorkerEntrypoint<Env> {
  override fetch(request: Request) {
    return anonymousHome.fetch(request, this.env, this.ctx)
  }
}

export default server
