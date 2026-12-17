import type { Context } from 'hono'
import { langOf } from '../site/lang'
import { embeddedPages, parseArticle, renderArticle } from './markdown'
import {
  keepPublicFragment,
  publicFragmentKey,
  readPublicFragment,
} from './public-fragments'
import { readArticle } from './store'
import { resolveEmbeds } from './embed-store'
import type { ViewerArticle } from './viewer-article'
/**
 * The article under the slides, as this reader may see it: a published one by
 * anyone who sees the slides, a draft by its author alone. The slides are
 * public or the reader is their author, since the viewer answers nothing
 * else. Its HTML is made here, from the text, by the one renderer.
 */
export async function articleFor<E extends { Bindings: Env }>(
  c: Context<E>,
  deck: Readonly<{
    deckId: string
    handle: string
    slug: string
    version: Readonly<{
      id: string
      coverPath: string | null
    }> | null
    seenByAuthor: boolean
  }>,
  base: URL | null,
): Promise<ViewerArticle | null> {
  const stored = await readArticle(c.env.DB, deck.deckId)
  if (!stored || (stored.status === 'draft' && !deck.seenByAuthor)) return null
  const origin = c.env.PUBLIC_ORIGIN
  const lang = langOf(c)
  const key =
    deck.seenByAuthor || !deck.version
      ? null
      : publicFragmentKey(origin, deck.version.id, stored.revision, lang)
  const cached = key === null ? undefined : readPublicFragment(key, stored.body)
  if (cached !== undefined) return { html: cached, status: stored.status }
  // A missing embedded deck can become public without changing this article.
  const parsed = parseArticle(stored.body)
  const pages = embeddedPages(parsed, origin)
  const name = { handle: deck.handle, slug: deck.slug }
  const embeds = await resolveEmbeds(c.env.DB, {
    pages,
    own: deck.seenByAuthor
      ? { ...name, audience: 'author', previewVersion: deck.version }
      : {
          ...name,
          audience: 'reader',
          readVersionId: deck.version?.id ?? null,
        },
    contentBase: base,
  })
  const html = renderArticle(parsed, { origin, embeds, lang })
  if (key !== null && pages.length === 0)
    keepPublicFragment(key, stored.body, html)
  return { html, status: stored.status }
}
