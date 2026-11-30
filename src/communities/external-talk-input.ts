import { parseLinkPath } from '../links/link-address'

export type ExternalTalkFields = Readonly<{
  meetingUrl: string
  url: string
  title: string
  presenter: string
}>

const httpUrl = (value: string) => {
  const url = URL.parse(value.trim())
  return url &&
    (url.protocol === 'https:' || url.protocol === 'http:') &&
    !url.username &&
    !url.password
    ? url.href
    : null
}

export const readableMeetingTalk = (
  row: Pick<ExternalTalkFields, 'url' | 'meetingUrl'>,
) => httpUrl(row.url) !== null && httpUrl(row.meetingUrl) !== null

export function parseExternalTalk(fields: ExternalTalkFields) {
  const meetingUrl = httpUrl(fields.meetingUrl)
  if (!meetingUrl || parseLinkPath(meetingUrl).kind === 'refused')
    return { ok: false, reason: 'meetingUrl' } as const
  const url = httpUrl(fields.url)
  if (!url) return { ok: false, reason: 'url' } as const
  const title = fields.title.trim()
  const presenter = fields.presenter.trim()
  if (!title || Array.from(title).length > 100)
    return { ok: false, reason: 'title' } as const
  if (Array.from(presenter).length > 50)
    return { ok: false, reason: 'presenter' } as const
  return { ok: true, value: { meetingUrl, url, title, presenter } } as const
}
