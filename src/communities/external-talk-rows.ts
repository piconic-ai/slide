import { html } from 'hono/html'
import { reportTitle } from '../reports/pages'
import type { Lang } from '../site/i18n'
import { siteNameOf } from '../links/link'
import { linkCheckTrigger } from '../share/link-check'
import type { ExternalTalkFields } from './external-talk-input'

export type ExternalTalkRow = Pick<
  ExternalTalkFields,
  'url' | 'title' | 'presenter'
> & { id: number }

export const externalTalkRows = <T extends ExternalTalkRow>(
  talks: readonly T[],
  lang: Lang,
  action?: (talk: T) => ReturnType<typeof html> | string,
) =>
  html`<ul class="link-rows">
    ${talks.map(
      (talk) =>
        html`<li class="link-row">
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
          <a class="button-secondary" href="/reports/external/${talk.id}"
            >${reportTitle(lang)}</a
          >
          ${action?.(talk)}
        </li>`,
    )}
  </ul>`
