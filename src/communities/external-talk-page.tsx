import { routeOf } from '@/zero/shared'
import type { Lang } from '../site/i18n'
import { talkText as text } from './external-talk-text'

export const externalAddTitle = (lang: Lang) => text[lang].add
export function externalAddEntry(
  id: number,
  lang: Lang,
  entry?: Readonly<{
    meetingUrl: string
    fromGathered: boolean
    communityName?: string
    returnTo: string
    appearance?: 'text'
  }>,
): Readonly<{ href: string; label: string; appearance: 'text' | 'button' }> {
  const query: Record<string, string> = {}
  if (entry) {
    query.meetingUrl = entry.meetingUrl
    if (entry.fromGathered) query.from = 'gathered'
    query.returnTo = entry.returnTo
  }
  return {
    href: routeOf('GET /communities/:id/external-talks/new', {
      params: { id: String(id) },
      query,
    }),
    label:
      externalAddTitle(lang) +
      (entry?.communityName ? ` (${entry.communityName})` : ''),
    appearance: entry?.appearance ?? 'button',
  }
}

export function talkActionPath(
  id: number,
  talk: number,
  action: 'edit' | 'remove',
  returnTo?: string,
) {
  const params = { id: String(id), talk: String(talk) }
  const query: Record<string, string> = returnTo ? { returnTo } : {}
  return action === 'edit'
    ? routeOf('GET /communities/:id/external-talks/:talk/edit', {
        params,
        query,
      })
    : routeOf('GET /communities/:id/external-talks/:talk/remove', {
        params,
        query,
      })
}

export const externalRemoveTitle = (lang: Lang) =>
  lang === 'ja' ? '掲載を削除' : 'Remove listing'

export const externalEditTitle = (lang: Lang) => text[lang].editTitle
