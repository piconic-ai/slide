import { html } from 'hono/html'
import type { Lang } from '../site/i18n'
import { xPostId, X_POST_ORIGIN } from './x-post'

export function xPostFrame(href: string, lang: Lang) {
  const id = xPostId(href)
  if (!id) return ''
  return html`<iframe
    class="x-post"
    data-x-post="${id}"
    title="${lang === 'ja' ? 'X の投稿' : 'Post on X'}"
    data-x-post-src="${X_POST_ORIGIN}/embed/Tweet.html?id=${id}&amp;lang=${lang}&amp;dnt=true"
    height="1"
    loading="lazy"
    referrerpolicy="no-referrer"
    sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
  ></iframe>`
}
