/** @jsxImportSource hono/jsx */
import { CompactDeckCard } from '@/components/CompactDeckCard'
import { ListTitleTranslation } from '@/components/ListTitleTranslation'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import { compactDeckOf } from '../site/compact-deck-page'
import type { Lang } from '../site/i18n'
import { ExternalDocumentCard } from '@/components/ExternalDocumentCard'
import type { externalDocumentRelated } from './external-document-related-store'

export function externalDocumentRelatedSection(
  related: Awaited<ReturnType<typeof externalDocumentRelated>>,
  contentBase: URL | null,
  lang: Lang,
  translation?: CommunityTitleTranslation,
) {
  if (!related.decks.length && !related.external.length) return null
  return (
    <section class="viewer-talks">
      <div class="viewer-talks-head">
        <h2>{lang === 'ja' ? '関連スライド' : 'Related slides'}</h2>
      </div>
      {translation && (
        <ListTitleTranslation target={lang} {...translation.caps} />
      )}
      <ul class="deck-grid deck-grid-4">
        {related.decks.map((talk) => (
          <CompactDeckCard
            key={`${talk.handle}/${talk.slug}`}
            deck={compactDeckOf(talk, contentBase)}
            translation={
              talk.deploymentId
                ? translation?.titles.get(talk.deploymentId)
                : undefined
            }
          />
        ))}
        {related.external.map((talk) => (
          <ExternalDocumentCard key={talk.id} talk={talk} />
        ))}
      </ul>
    </section>
  )
}
