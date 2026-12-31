import { articleTranslation } from '../articles/article-translation'
import { hasArticleFrames, otherTitles } from '../articles/markdown'
import type { ViewerArticle } from '../articles/viewer-article'
import type { Lang } from '../site/i18n'
import type { ReceiveCaps } from '../translations/receive-caps'
import { worthAsking } from '../translations/source-language'
import { asksForDescription, asksForTitle } from './viewer-text-translation'
import type { NoticeText } from './viewer-translation-notice'

export function noticeCandidates(
  view: Readonly<{
    title: string | null
    description: string | null
    article: ViewerArticle | null
    coverFace: Readonly<{ imageUrl: string | null }> | null
    translation: Readonly<{ caps: ReceiveCaps }> | null
    translatedCovers?: boolean
  }>,
  lang: Lang,
  publicDeck: boolean,
): NoticeText[] {
  if (view.coverFace || !view.translation) return []
  const candidates: NoticeText[] = []
  const asksTitle = asksForTitle(view, lang)
  if (asksTitle) candidates.push('title')
  if (asksForDescription(view, lang)) candidates.push('description')
  if (publicDeck && view.article?.status === 'published') {
    if (articleTranslation(view.article, lang, view.translation.caps))
      candidates.push('article')
    if (asksTitle && hasArticleFrames(view.article.html))
      candidates.push('article-frame')
    const others = view.translatedCovers ? otherTitles(view.article.html) : []
    if (others.some((title) => worthAsking([title], lang)))
      candidates.push('article-page')
  }
  return candidates
}
