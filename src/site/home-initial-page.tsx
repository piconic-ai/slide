/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { RequestContext } from 'hono/jsx-renderer'
import { homeContent, type HomeContent } from './home-content'
import type { Lang } from './i18n'
import { HOME_CONTENT_END, HOME_CONTENT_START } from './home-assets'

/** Puts the content into the shell built for its language (home-page.tsx). */
export function withHomeContent(
  shell: string,
  c: Context,
  lang: Lang,
  content: HomeContent,
) {
  const first = shell.indexOf(HOME_CONTENT_START)
  const last = shell.indexOf(
    HOME_CONTENT_END,
    first + HOME_CONTENT_START.length,
  )
  if (first < 0 || last < 0)
    throw new Error('The built top page has no place for its content')
  const written = (
    <RequestContext.Provider value={c}>
      {homeContent(lang, content)}
    </RequestContext.Provider>
  )
  return (
    shell.slice(0, first) +
    String(written) +
    shell.slice(last + HOME_CONTENT_END.length)
  )
}
