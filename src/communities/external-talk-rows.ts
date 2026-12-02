import { html } from 'hono/html'
import { externalDocumentCard } from './external-document-card'
import { talkActionPath } from './external-talk-page'
import { moreMenu } from '../site/more-menu'
import { reportTitle } from '../reports/pages'
import type { Lang } from '../site/i18n'
import { siteNameOf } from '../links/link'
import { linkCheckTrigger } from '../share/link-check'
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
  return moreMenu(
    lang,
    html`${source && html`<a href="${source}" rel="noopener nofollow ugc" ${linkCheckTrigger()}>${siteNameOf(source)} ↗</a>`}
      ${
        manage !== null &&
        html`
          <a href="${talkActionPath(manage, talk.id, 'edit', returnTo)}"
            >${lang === 'ja' ? '編集' : 'Edit'}</a
          >
          <a href="${talkActionPath(manage, talk.id, 'remove', returnTo)}"
            >${lang === 'ja' ? '削除' : 'Delete'}</a
          >
        `
      } <a href="/reports/external/${talk.id}">${reportTitle(lang)}</a>`,
  )
}

function presenterPost(postUrl: string | null, lang: Lang) {
  if (!postUrl) return ''
  return html` <a
    class="external-presenter-post"
    href="${postUrl}"
    target="_blank"
    rel="noopener nofollow ugc"
    ${linkCheckTrigger()}
    >${lang === 'ja' ? '発表者の投稿を見る ↗' : 'View the presenter’s post ↗'}</a
  >`
}

export const externalTalkCards = (
  talks: readonly ShownExternalTalk[],
  lang: Lang,
  returnTo: string,
) =>
  html`<ul class="deck-grid">
    ${talks.map((talk) =>
      externalDocumentCard(
        talk,
        html`${presenterPost(talk.presenterPostUrl, lang)}
        ${externalTalkMenu(talk, lang, returnTo, talk.url)}`,
      ),
    )}
  </ul>`
