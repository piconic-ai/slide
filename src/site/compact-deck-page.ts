import { pageShotPath } from '../covers/shot'
import { CompactSlideCover } from '../../components/CompactSlideCover'
import { jsx } from 'hono/jsx'
import { html } from 'hono/html'
import type { HtmlEscapedString } from 'hono/utils/html'

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

export function compactDeckCard(
  deck: Readonly<{
    name: string
    href: string
    coverUrl: string | null
    deploymentId: string
    authorHref: string
    handle: string
  }>,
  action: Html | string = '',
) {
  return html`<li class="deck-card">
    ${jsx(CompactSlideCover, {
      href: deck.href,
      name: deck.name,
      coverUrl: deck.coverUrl,
      previewPages: deck.coverUrl
        ? [1, 2, 3].map((page) => pageShotPath(deck.deploymentId, page))
        : undefined,
    })}
    <p class="card-meta">
      <a href="${deck.authorHref}">@${deck.handle}</a> ${action}
    </p>
  </li>`
}
