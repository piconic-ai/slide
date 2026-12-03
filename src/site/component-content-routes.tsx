/** @jsxImportSource hono/jsx */
import { BfScripts } from '@barefootjs/hono/scripts'
import type { Context } from 'hono'
import { html } from 'hono/html'
import type { Child } from 'hono/jsx'
import { RequestContext } from 'hono/jsx-renderer'

/** Register generated modules while rendering cards inside an existing HTML document. */
export function componentContent(context: Context, content: () => Child) {
  const Body = () => <>{content()}</>
  return html`${(
    <RequestContext.Provider value={context}>
      <Body />
      <BfScripts />
    </RequestContext.Provider>
  )}`
}
