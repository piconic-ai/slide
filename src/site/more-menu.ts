import { html } from 'hono/html'
import { messages, type Lang } from './i18n'

const text = messages({
  ja: { more: 'そのほかの操作' },
  en: { more: 'More actions' },
})

export const moreMenu = (lang: Lang, items: ReturnType<typeof html>) =>
  html`<details class="action-menu more-menu" data-menu>
    <summary
      class="button-icon"
      aria-label="${text[lang].more}"
      aria-expanded="false"
    >
      <span aria-hidden="true">⋯</span>
    </summary>
    <div class="menu-items">${items}</div>
  </details>`
