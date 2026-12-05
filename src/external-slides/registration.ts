import { kindOfUrl } from '../links/kind'
import { kindedOf, MAX_URL_LENGTH } from '../links/link'
import { normalizedUrlOf } from '../links/normalize'

export function parseRegistration(value: string) {
  const text = value.trim()
  const url = URL.parse(text)
  if (!url || /[\s\u0000-\u001f\u007f]/u.test(text))
    return { ok: false, reason: 'url_invalid' } as const
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return { ok: false, reason: 'url_scheme' } as const
  if (url.username || url.password)
    return { ok: false, reason: 'url_credentials' } as const
  if (text.length > MAX_URL_LENGTH || url.href.length > MAX_URL_LENGTH)
    return { ok: false, reason: 'url_too_long' } as const
  const kind = kindedOf(kindOfUrl(url.href), url.href)
  if (!kind) return { ok: false, reason: 'url_invalid' } as const
  return {
    ok: true,
    value: {
      link: { ...kind, url: url.href, title: null },
      normalized: normalizedUrlOf(url.href),
      title: url.host + url.pathname,
    },
  } as const
}

export type Registration = Extract<
  ReturnType<typeof parseRegistration>,
  { ok: true }
>['value']
