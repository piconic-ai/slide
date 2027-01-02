import type { Context } from 'hono'
import type { Lang } from '../site/i18n'
import { langOf } from '../site/lang'
import { embeddedPages, parseArticle, renderArticle } from './markdown'
import {
  keepPublicFragment,
  publicFragmentKey,
  readPublicFragment,
} from './public-fragments'
import { readArticle } from './store'
import { resolveEmbeds } from './embed-store'
import { withTitles } from './embed-titles-shared-routes'
import type { ViewerArticle } from './viewer-article'
/**
 * The article under the slides, as this reader may see it: a published one by
 * anyone who sees the slides, a draft by its author alone. The slides are
 * public or the reader is their author, since the viewer answers nothing
 * else. An author has a published article as everybody else has it, but not
 * a draft, or one under a version that readers are not shown. Its HTML is
 * made here, from the text, by the one renderer.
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
    /** "preview": by the author, of what readers are not shown. */
    seenBy: 'reader' | 'author' | 'preview'
  }>,
  base: URL | null,
  /** In which pages of other slides are shown where they are kept in it. */
  language: Lang | null = null,
): Promise<ViewerArticle | null> {
  const stored = await readArticle(c.env.DB, deck.deckId)
  if (!stored) return null
  const isDraft = stored.status === 'draft'
  if (isDraft && deck.seenBy === 'reader') return null
  const asReader = !isDraft && deck.seenBy !== 'preview'
  const origin = c.env.PUBLIC_ORIGIN
  const lang = langOf(c)
  const key =
    asReader && deck.version
      ? publicFragmentKey(origin, deck.version.id, stored.revision, lang)
      : null
  const cached = key === null ? undefined : readPublicFragment(key, stored.body)
  if (cached !== undefined) return { html: cached, status: stored.status }
  // A missing embedded deck can become public without changing this article.
  const parsed = parseArticle(stored.body)
  const pages = embeddedPages(parsed, origin)
  const name = { handle: deck.handle, slug: deck.slug }
  const found = await resolveEmbeds(c.env.DB, {
    pages,
    own: asReader
      ? {
          ...name,
          audience: 'reader',
          readVersionId: deck.version?.id ?? null,
        }
      : { ...name, audience: 'author', previewVersion: deck.version },
    contentBase: base,
    language: asReader ? language : null,
  })
  const embeds =
    asReader && language ? await withTitles(c.env, found, language) : found
  const html = renderArticle(parsed, { origin, embeds, lang })
  if (key !== null && pages.length === 0)
    keepPublicFragment(key, stored.body, html)
  return { html, status: stored.status }
}
