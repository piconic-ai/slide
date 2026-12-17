import { articleTranslation } from '../articles/article-translation'
import { hasArticleFrames } from '../articles/markdown'
import type { ViewerArticle } from '../articles/viewer-article'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { descriptionHoldMark, holdsTitle } from './viewer-text-translation'
import type { NoticeText } from './viewer-translation-notice'

export function noticeCandidates(
  view: Readonly<{
    title: string | null
    description: string | null
    article: ViewerArticle | null
    coverFace: Readonly<{ imageUrl: string | null }> | null
    translation: Readonly<{ caps: ReceiveCaps }> | null
  }>,
  lang: Lang,
  publicDeck: boolean,
): NoticeText[] {
  if (view.coverFace || !view.translation) return []
  const candidates: NoticeText[] = []
  const holdTitle = holdsTitle(view, lang)
  if (holdTitle) candidates.push('title')
  if (descriptionHoldMark(view, lang) === '') candidates.push('description')
  if (publicDeck && view.article?.status === 'published') {
    if (articleTranslation(view.article, lang, view.translation.caps))
      candidates.push('article')
    if (holdTitle && hasArticleFrames(view.article.html))
      candidates.push('article-frame')
  }
  return candidates
}
