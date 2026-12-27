/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { RequestContext } from 'hono/jsx-renderer'
import { homeContent, type HomeContent } from './home-content'
import { LANGS, langHref, type Lang } from './i18n'
import { HOME_CONTENT_END, HOME_CONTENT_START } from './home-assets'
import { withoutPresses } from './home-presses'

/**
 * The ways to other languages, which the shell has for the bare address, with what
 * else was asked for (F03-AC251), but how much the page showed.
 */
function withWaysToLanguages(shell: string, url: URL) {
  const asked = withoutPresses(url)
  const bare = new URL('/', url)
  return LANGS.reduce(
    (written, lang) =>
      written.replace(
        `href="${langHref(bare, lang)}"`,
        () => `href="${langHref(asked, lang).replaceAll('&', '&amp;')}"`,
      ),
    shell,
  )
}

/** Puts the content into the shell built for its language (home-page.tsx). */
export function withHomeContent(
  shell: string,
  c: Context,
  lang: Lang,
  /** As its reader asked for it: a request for the shared page has one of its own. */
  url: URL,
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
    withWaysToLanguages(shell.slice(0, first), url) +
    String(written) +
    shell.slice(last + HOME_CONTENT_END.length)
  )
}
