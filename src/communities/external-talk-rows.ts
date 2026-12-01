import { html } from 'hono/html'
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

export const externalTalkRows = <T extends ExternalTalkRow>(
  talks: readonly T[],
  lang: Lang,
  action?: (talk: T) => ReturnType<typeof html> | string,
) =>
  html`<ul class="link-rows">
    ${talks.map(
      (talk) =>
        html`<li class="link-row external-talk-row">
          <a
            class="link-row-body"
            href="${talk.url}"
            rel="noopener nofollow ugc"
            ${linkCheckTrigger()}
          >
            <span>${talk.title}</span>
            ${talk.presenter && html`<span class="link-row-site">${talk.presenter}</span>`}
            <span class="link-row-site">${siteNameOf(talk.url)}</span>
          </a>
          ${rowActions(action?.(talk), talk.presenterPostUrl, lang)}
          ${moreMenu(lang, html`<a href="/reports/external/${talk.id}">${reportTitle(lang)}</a>`)}
        </li>`,
    )}
  </ul>`
