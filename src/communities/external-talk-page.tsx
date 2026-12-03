/** @jsxImportSource hono/jsx */
import type { Lang } from '../site/i18n'
import { communityActionPath } from './community'
import { talkText as text } from './external-talk-text'

export const externalAddPath = (id: number) =>
  communityActionPath(id, 'external-talks/new')
export const externalAddTitle = (lang: Lang) => text[lang].add
export const externalAddLink = (
  id: number,
  lang: Lang,
  entry?: Readonly<{
    meetingUrl: string
    fromGathered: boolean
    communityName?: string
    returnTo: string
    appearance?: 'text'
  }>,
) => {
  const query = new URLSearchParams()
  if (entry) {
    query.set('meetingUrl', entry.meetingUrl)
    if (entry.fromGathered) query.set('from', 'gathered')
    query.set('returnTo', entry.returnTo)
  }
  return (
    <a
      class={
        entry?.appearance === 'text'
          ? 'community-add-external'
          : 'button-secondary'
      }
      href={externalAddPath(id) + (entry ? '?' + query : '')}
    >
      {externalAddTitle(lang)}
      {entry?.communityName ? ` (${entry.communityName})` : ''}
    </a>
  )
}

export function talkActionPath(
  id: number,
  talk: number,
  action: 'edit' | 'remove',
  returnTo?: string,
) {
  const path = communityActionPath(id, `external-talks/${talk}/${action}`)
  return returnTo ? path + '?' + new URLSearchParams({ returnTo }) : path
}

export const externalRemoveTitle = (lang: Lang) =>
  lang === 'ja' ? '掲載を削除' : 'Remove listing'

export const externalEditTitle = (lang: Lang) => text[lang].editTitle
