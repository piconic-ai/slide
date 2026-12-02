/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { html } from 'hono/html'
import { RequestContext } from 'hono/jsx-renderer'
import { BfScripts } from '@barefootjs/hono/scripts'
import { AccountPicker } from '@/components/AccountPicker'
import type { Lang } from './i18n'

const style = html`<style>
  .account-picker {
    display: grid;
    gap: 8px;
  }
  .account-picker input[role='combobox'] {
    width: 100%;
    max-width: none;
    box-sizing: border-box;
  }
  .account-picker [role='listbox'],
  .account-picker .account-card {
    border: 1px solid var(--control-border, var(--muted-foreground));
    border-radius: 8px;
    overflow: hidden;
  }
  .account-picker [role='listbox'] {
    max-height: min(18rem, 40vh);
    overflow-y: auto;
  }
  .account-picker [role='option'],
  .account-picker .account-card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
  }
  .account-picker [role='option'] {
    cursor: pointer;
    border-inline-start: 3px solid transparent;
  }
  .account-picker [role='option'] + [role='option'] {
    border-top: 1px solid var(--border);
  }
  .account-picker [role='option']:hover,
  .account-picker [aria-selected='true'] {
    background: var(--muted);
    border-inline-start-color: var(--foreground);
  }
  .account-picker button {
    justify-self: start;
  }
  .account-picker .account-card a {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
  }
  .account-picker [hidden],
  .account-picker [role='status']:empty {
    display: none;
  }
</style>`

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
  return html`${style}${(
    <RequestContext.Provider value={context}>
      <AccountPicker {...options} lang={lang} />
      <BfScripts />
    </RequestContext.Provider>
  )}`
}
