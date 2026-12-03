/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { messages, type Lang } from './i18n'

const text = messages({
  ja: { more: 'そのほかの操作' },
  en: { more: 'More actions' },
})

export function moreMenu(lang: Lang, items: Child) {
  return (
    <details class="action-menu more-menu" data-menu="">
      <summary
        class="button-icon"
        aria-label={text[lang].more}
        aria-expanded="false"
      >
        <span aria-hidden="true">⋯</span>
      </summary>
      <div class="menu-items">{items}</div>
    </details>
  )
}
