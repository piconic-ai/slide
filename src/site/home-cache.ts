import { routeOf } from '@/zero/shared'
import { isLang, LANG_COOKIE, type Lang } from './i18n'

/** Only a plain request for the management home may reuse anonymous HTML. */
export function canShareHome(request: Request, publicOrigin: string) {
  const url = new URL(request.url)
  if (
    url.origin !== publicOrigin ||
    url.pathname !== routeOf('GET /') ||
    url.search ||
    !['GET', 'HEAD'].includes(request.method) ||
    request.headers.has('Authorization')
  )
    return false
  const cookie = request.headers.get('Cookie')
  if (!cookie) return true
  const [name, value, ...extra] = cookie.trim().split('=')
  return name === LANG_COOKIE && isLang(value) && extra.length === 0
}

export function homeCacheKey(
  origin: string,
  build: string,
  lang: Lang,
  generation: string,
) {
  return new URL(
    `/_home/shared/${encodeURIComponent(build)}/${lang}/${generation}`,
    origin,
  )
}
