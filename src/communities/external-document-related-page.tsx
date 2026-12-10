/** @jsxImportSource hono/jsx */
import { compactDeckCard, compactDeckOf } from '../site/compact-deck-page'
import type { Lang } from '../site/i18n'
import { ExternalDocumentCard } from '@/components/ExternalDocumentCard'
import type { externalDocumentRelated } from './external-document-related-store'

export function externalDocumentRelatedSection(
  related: Awaited<ReturnType<typeof externalDocumentRelated>>,
  contentBase: URL | null,
  lang: Lang,
) {
  if (!related.decks.length && !related.external.length) return null
  return (
    <section class="viewer-talks">
      <div class="viewer-talks-head">
        <h2>{lang === 'ja' ? '関連スライド' : 'Related slides'}</h2>
      </div>
      <ul class="deck-grid deck-grid-4">
        {related.decks.map((talk, index) =>
          compactDeckCard(compactDeckOf(talk, contentBase), `related-${index}`),
        )}
        {related.external.map((talk) => (
          <ExternalDocumentCard key={talk.id} talk={talk} />
        ))}
      </ul>
    </section>
  )
}
