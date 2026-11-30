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

export function externalMeetingUrl(value: string) {
  const url = httpUrl(value)
  return url && parseLinkPath(url).kind === 'address' ? url : null
}

export function parseExternalTalk(fields: ExternalTalkFields) {
  const meetingUrl = externalMeetingUrl(fields.meetingUrl)
  if (!meetingUrl) return { ok: false, reason: 'meetingUrl' } as const
  const url = httpUrl(fields.url)
  if (!url) return { ok: false, reason: 'url' } as const
  const text = parseExternalTalkText(fields)
  if (!text.ok) return text
  return { ok: true, value: { meetingUrl, url, ...text.value } } as const
}

export type ExternalTalkText = Pick<ExternalTalkFields, 'title' | 'presenter'>

export function externalTalkTitle(value: string): string | null {
  const title = value.trim()
  return title && Array.from(title).length <= 100 ? title : null
}

export function parseExternalTalkText(fields: ExternalTalkText) {
  const title = externalTalkTitle(fields.title)
  const presenter = fields.presenter.trim()
  if (!title) return { ok: false, reason: 'title' } as const
  if (Array.from(presenter).length > 50)
    return { ok: false, reason: 'presenter' } as const
  return { ok: true, value: { title, presenter } } as const
}
