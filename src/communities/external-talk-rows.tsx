/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { MoreMenu } from '@/components/MoreMenu'
import { talkActionPath } from './external-talk-page'
import { reportTitle } from '../reports/pages'
import type { Lang } from '../site/i18n'
import type { ExternalTalkFields } from './external-talk-input'

export type ExternalTalkRow = Pick<
  ExternalTalkFields,
  'url' | 'title' | 'presenter'
> & { id: number; presenterPostUrl: string | null }

export type ShownExternalTalk = ExternalTalkRow & {
  managedCommunityId: number | null
}

export function externalTalkMenu(
  talk: Pick<ShownExternalTalk, 'id' | 'managedCommunityId'>,
  lang: Lang,
  returnTo?: string,
) {
  const manage = talk.managedCommunityId
  return (
    <MoreMenu lang={lang}>
      {manage !== null && (
        <>
          <a href={talkActionPath(manage, talk.id, 'edit', returnTo)}>
            {lang === 'ja' ? '編集' : 'Edit'}
          </a>
          <a href={talkActionPath(manage, talk.id, 'remove', returnTo)}>
            {lang === 'ja' ? '削除' : 'Delete'}
          </a>
        </>
      )}
      <a
        href={routeOf('GET /reports/external/:id', {
          params: { id: String(talk.id) },
        })}
      >
        {reportTitle(lang)}
      </a>
    </MoreMenu>
  )
}
