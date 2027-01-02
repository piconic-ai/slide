/** @jsxImportSource hono/jsx */
import { StatusChip } from '@/components/StatusChip'
import { raw } from 'hono/html'
import { ArticlePageFrames } from '@/components/ArticlePageFrames'
import { ArticlePageNavigation } from '@/components/ArticlePageNavigation'
import { EmbedTitles } from '@/components/EmbedTitles'
import { messages, type Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { ArticleStatus } from './article'
import { markedArticleHtml } from './article-translation'
import { asksForTitles, hasArticleFrames } from './markdown'

const text = messages({
  ja: { label: '記事', draft: '下書き' },
  en: { label: 'Article', draft: 'Draft' },
})

/** An article, ready for the viewer: its HTML and its state. */
export type ViewerArticle = Readonly<{
  /** The HTML `renderArticle` made, the only HTML an article is shown as. */
  html: string
  status: ArticleStatus
}>

/**
 * The viewer's article, straight under the description and the related links.
 * It has no heading of its own: the article's text is what the reader came to
 * read under the slides, and its own headings start at h3. The section is
 * named for assistive technology only. A draft is shown to its author alone,
 * who sees the tag "Draft" above the text, and otherwise it looks as readers
 * see it. An article with nothing in it holds nothing at all: no tag, no
 * white space.
 */
export const viewerArticleSection = (
  article: ViewerArticle | null,
  lang: Lang,
  caps: ReceiveCaps | null = null,
) => {
  if (article === null || article.html.trim() === '') return ''
  const marked = markedArticleHtml(article, lang, caps)
  const isPublished = article.status === 'published'
  return (
    <section
      class="viewer-article"
      data-viewer-article=""
      // The pages of other slides may be in the reader's language (F50-AC319).
      data-translates-pages={isPublished && caps ? '' : undefined}
      aria-label={text[lang].label}
    >
      {!isPublished && (
        <div class="viewer-article-head">
          <StatusChip state="draft">{text[lang].draft}</StatusChip>
        </div>
      )}
      <div
        class="article-text"
        data-article-translation={marked === null ? undefined : ''}
      >
        {raw(marked ?? article.html)}
      </div>
      {article.html.includes(' data-article-jump="') && (
        <ArticlePageNavigation __instanceId="ArticlePageNavigation_article" />
      )}
      {isPublished && hasArticleFrames(article.html) && (
        <ArticlePageFrames __instanceId="ArticlePageFrames_article" />
      )}
      {isPublished && caps && asksForTitles(article.html) && (
        <EmbedTitles
          __instanceId="EmbedTitles_article"
          target={lang}
          {...caps}
        />
      )}
    </section>
  )
}
