import { html } from 'hono/html'
import { messages, type Lang } from './i18n'

const text = messages({
  ja: { more: 'そのほかの操作' },
  en: { more: 'More actions' },
})

export function moreMenu(lang: Lang, items: ReturnType<typeof html>) {
  const label = text[lang].more
  return html`<details class="action-menu more-menu" data-menu>
    <summary class="button-icon" aria-label="${label}" aria-expanded="false">
      <span aria-hidden="true">⋯</span>
    </summary>
    <div class="menu-items">${items}</div>
  </details>`
}
