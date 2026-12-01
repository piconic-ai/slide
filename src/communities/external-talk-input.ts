import { parseLinkPath } from '../links/link-address'

export type ExternalTalkFields = Readonly<{
  meetingUrl: string
  url: string
  title: string
  presenter: string
  presenterPostUrl?: string | null
}>

export const externalHttpUrl = (value: string) => {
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
) =>
  externalHttpUrl(row.url) !== null && externalHttpUrl(row.meetingUrl) !== null

export function externalMeetingUrl(value: string) {
  const url = externalHttpUrl(value)
  return url && parseLinkPath(url).kind === 'address' ? url : null
}

export function parseExternalTalk(fields: ExternalTalkFields) {
  const meetingUrl = externalMeetingUrl(fields.meetingUrl)
  if (!meetingUrl) return { ok: false, reason: 'meetingUrl' } as const
  const slide = parseExternalTalkEdit(fields)
  if (!slide.ok) return slide
  return { ok: true, value: { meetingUrl, ...slide.value } } as const
}

export type ExternalTalkEdit = Omit<ExternalTalkFields, 'meetingUrl'>

export function parseExternalTalkEdit(fields: ExternalTalkEdit) {
  const url = externalHttpUrl(fields.url)
  if (!url) return { ok: false, reason: 'url' } as const
  const text = parseExternalTalkText(fields)
  if (!text.ok) return text
  return { ok: true, value: { url, ...text.value } } as const
}

type ExternalTalkText = Pick<
  ExternalTalkFields,
  'title' | 'presenter' | 'presenterPostUrl'
>

export function externalTalkTitle(value: string): string | null {
  const title = value.trim()
  return title && Array.from(title).length <= 100 ? title : null
}

function parseExternalTalkText(fields: ExternalTalkText) {
  const title = externalTalkTitle(fields.title)
  const presenter = fields.presenter.trim()
  if (!title) return { ok: false, reason: 'title' } as const
  if (Array.from(presenter).length > 50)
    return { ok: false, reason: 'presenter' } as const
  if (fields.presenterPostUrl === undefined)
    return { ok: true, value: { title, presenter } } as const
  const written = fields.presenterPostUrl?.trim() ?? ''
  const presenterPostUrl = externalHttpUrl(written)
  if (written && !presenterPostUrl)
    return { ok: false, reason: 'presenterPostUrl' } as const
  return { ok: true, value: { title, presenter, presenterPostUrl } } as const
}
