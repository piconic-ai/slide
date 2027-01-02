/** @jsxImportSource hono/jsx */
import { ListTitles } from '@/components/ListTitles'
import { SlideCard } from '@/components/SlideCard'
import type { CommunityTitleTranslation } from '../share/list-title-translation'
import type { Lang } from '../site/i18n'
import { listedDeck, listedTalk } from '../site/listed-slide'
import { inLanguage, type KeptSlides } from '../site/shown-slide'
import { NEW_SLIDE_SIZES } from '../site/slide-list-shape'
import type { externalDocumentRelated } from './external-document-related-store'

/** The other slides of the gatherings of one from elsewhere, as on any other page of a slide. */
export function externalDocumentRelatedSection(
  related: Awaited<ReturnType<typeof externalDocumentRelated>>,
  lang: Lang,
  translation?: CommunityTitleTranslation,
  kept?: KeptSlides,
) {
  if (!related.decks.length && !related.external.length) return null
  return (
    <section class="viewer-talks">
      <div class="viewer-talks-head">
        <h2 id="related-slides">
          {lang === 'ja' ? '関連スライド' : 'Related slides'}
        </h2>
      </div>
      {translation && <ListTitles target={lang} {...translation.caps} />}
      <div data-list-panel="">
        <ul class="slide-list slide-row" aria-labelledby="related-slides">
          {related.decks.map((deck) => (
            <SlideCard
              slide={inLanguage(listedDeck(deck), kept)}
              sizes={NEW_SLIDE_SIZES}
              translation={
                deck.deploymentId === null
                  ? undefined
                  : translation?.titles.get(deck.deploymentId)
              }
            />
          ))}
          {related.external.map((talk) => (
            <SlideCard slide={listedTalk(talk)} sizes={NEW_SLIDE_SIZES} />
          ))}
        </ul>
      </div>
    </section>
  )
}
