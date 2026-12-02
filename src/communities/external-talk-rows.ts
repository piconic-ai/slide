import { externalDocumentPath } from './external-document'
import { html } from 'hono/html'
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
  player: string | null
  managedCommunityId: number | null
}

function rowMenu(talk: ShownExternalTalk, lang: Lang, returnTo?: string) {
  const manage = talk.managedCommunityId
  return moreMenu(
    lang,
    html` ${
        manage !== null &&
        html`
          <a href="${talkActionPath(manage, talk.id, 'edit', returnTo)}"
            >${lang === 'ja' ? '編集' : 'Edit'}</a
          >
          <a href="${talkActionPath(manage, talk.id, 'remove', returnTo)}"
            >${lang === 'ja' ? '削除' : 'Delete'}</a
          >
        `
      }
      <a href="/reports/external/${talk.id}">${reportTitle(lang)}</a>`,
  )
}

function playerButton(talk: ShownExternalTalk, lang: Lang) {
  return talk.player
    ? html`<button
        class="button-secondary"
        type="button"
        data-external-player="${talk.player}"
        data-player-title="${talk.title}"
      >
        ${lang === 'ja' ? 'ここで見る' : 'View here'}
      </button>`
    : ''
}

function rowActions(
  action: ReturnType<typeof html> | string | undefined,
  postUrl: string | null,
  lang: Lang,
) {
  if (!postUrl) return action
  return html`<div class="external-talk-actions">
    ${action}
    <a
      href="${postUrl}"
      target="_blank"
      rel="noopener nofollow ugc"
      ${linkCheckTrigger()}
      >${lang === 'ja' ? '発表者の投稿を見る ↗' : 'View the presenter’s post ↗'}</a
    >
  </div>`
}

function talkLinks(talk: ShownExternalTalk, lang: Lang, showCover: boolean) {
  const source = html`<a
    class="link-row-body"
    href="${talk.url}"
    rel="noopener nofollow ugc"
    ${linkCheckTrigger()}
  >
    <span>${talk.title}</span>
    ${talk.presenter && html`<span class="link-row-site">${talk.presenter}</span>`}
    <span class="link-row-site">${siteNameOf(talk.url)}</span>
  </a>`
  if (!showCover) return source
  return html`<div class="link-row-body">
    <a
      class="deck-cover external-row-cover"
      href="${externalDocumentPath(talk.url)}"
      aria-label="${lang === 'ja' ? '資料を開く' : 'Open slides'} · ${talk.title}"
    >
      <span class="deck-cover-name" aria-hidden="true">${talk.title}</span>
      <img
        data-cover
        src="/covers/external-talk/${talk.id}"
        alt=""
        loading="lazy"
        referrerpolicy="no-referrer"
      />
    </a>
    ${source}
  </div>`
}

export const externalTalkRows = (
  talks: readonly ShownExternalTalk[],
  lang: Lang,
  returnTo?: string,
  showCover = false,
) =>
  html`<ul class="link-rows">
    ${talks.map(
      (talk) =>
        html`<li class="link-row external-talk-row">
          ${talkLinks(talk, lang, showCover)}
          ${rowActions(playerButton(talk, lang), talk.presenterPostUrl, lang)}
          ${rowMenu(talk, lang, returnTo)}
        </li>`,
    )}
  </ul>`
