import { messages, type Lang } from '../src/site/i18n'
import type { Child } from '../types'

const text = messages({
  ja: { more: 'そのほかの操作' },
  en: { more: 'More actions' },
})

/**
 * The "more actions" menu of a slide or an external slide: a button that opens
 * a list of links. It holds no state of its own (the page's own script opens
 * and closes every `data-menu`), so it is written without `'use client'`.
 */
export function MoreMenu(props: {
  lang: Lang
  /** Names the scope so the page renders the same ids on every response. */
  __instanceId?: string
  children?: Child
}) {
  const label = text[props.lang].more
  return (
    <details className="action-menu more-menu" data-menu="">
      <summary className="button-icon" aria-label={label}>
        <span aria-hidden="true">⋯</span>
      </summary>
      <div className="menu-items">{props.children}</div>
    </details>
  )
}
