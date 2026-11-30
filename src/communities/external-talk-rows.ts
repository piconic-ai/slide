import { html } from 'hono/html'
import { siteNameOf } from '../links/link'
import { linkCheckTrigger } from '../share/link-check'
import type { ExternalTalkFields } from './external-talk-input'

export type ExternalTalkRow = Pick<
  ExternalTalkFields,
  'url' | 'title' | 'presenter'
>

export const externalTalkRows = (talks: readonly ExternalTalkRow[]) =>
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
        </li>`,
    )}
  </ul>`
