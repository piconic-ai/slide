/** @jsxImportSource hono/jsx */
import { MoreMenu } from '@/components/MoreMenu'
import { externalDocumentCard } from './external-document-card'
import { talkActionPath } from './external-talk-page'
import { reportTitle } from '../reports/pages'
import type { Lang } from '../site/i18n'
import { siteNameOf } from '../links/link'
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
  source?: string,
) {
  const manage = talk.managedCommunityId
  return (
    <MoreMenu __instanceId={'MoreMenu_external_' + talk.id} lang={lang}>
      {source && (
        <a
          href={source}
          rel="noopener nofollow ugc"
          data-link-check=""
          aria-haspopup="dialog"
        >
          {siteNameOf(source)} ↗
        </a>
      )}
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
      <a href={'/reports/external/' + talk.id}>{reportTitle(lang)}</a>
    </MoreMenu>
  )
}

export function communityExternalCard(
  talk: ShownExternalTalk,
  lang: Lang,
  returnTo: string,
) {
  return externalDocumentCard(
    talk,
    <>
      {talk.presenterPostUrl && (
        <a
          class="external-presenter-post"
          href={talk.presenterPostUrl}
          target="_blank"
          rel="noopener nofollow ugc"
          data-link-check=""
          aria-haspopup="dialog"
        >
          {lang === 'ja'
            ? '発表者の投稿を見る ↗'
            : 'View the presenter’s post ↗'}
        </a>
      )}
      {externalTalkMenu(talk, lang, returnTo, talk.url)}
    </>,
  )
}
