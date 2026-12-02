/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { html } from 'hono/html'
import { RequestContext } from 'hono/jsx-renderer'
import { AccountPicker } from '@/components/AccountPicker'
import type { Lang } from './i18n'

/** Render the picker and collect its compiled client assets in the page's request. */
export function accountPicker(
  options: Readonly<{
    id: string
    searchPath: string
    label: string
    submitLabel: string
  }>,
  lang: Lang,
  context: Context,
) {
  return html`${(
    <RequestContext.Provider value={context}>
      <AccountPicker {...options} lang={lang} />
    </RequestContext.Provider>
  )}`
}
