import {
  viewerArticleSection,
  type ViewerArticle,
} from '../articles/viewer-article'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'

/**
 * Where the viewer shows a deck's article, under the related links and above
 * the citations. With nothing to show it holds nothing at all, heading and
 * white space included. The section itself is the article work's
 * (`src/articles/viewer-article.ts`).
 */
export const viewerArticleFrame = (
  view: Readonly<{
    article: ViewerArticle | null
    translation: Readonly<{ caps: ReceiveCaps }> | null
    coverFace: Readonly<{ imageUrl: string | null }> | null
  }>,
  lang: Lang,
  publicDeck: boolean,
) =>
  viewerArticleSection(
    view.article,
    lang,
    publicDeck && !view.coverFace ? (view.translation?.caps ?? null) : null,
  )
