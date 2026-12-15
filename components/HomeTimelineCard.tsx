'use client'

import type { RecentDeck } from '../src/share/recent'
import type { Lang } from '../src/site/i18n'
import type { CoverLoading, DeckSource } from '../src/site/home-timeline'
import { CompactSlideCover } from './CompactSlideCover'
import { DeckMeta } from './DeckMeta'

/** A slide of the timeline; a followed slide may also identify its source. */
export type TimelineDeck = RecentDeck & Readonly<{ source?: DeckSource }>

export function HomeTimelineCard(props: {
  deck: TimelineDeck
  lang: Lang
  cover?: CoverLoading
}) {
  // The client checks the reader's language before holding a JSON card.
  const marked = props.deck.translationAllowed
  return (
    <div
      className="timeline-card-body"
      data-translation-handle={marked ? props.deck.handle : undefined}
      data-translation-slug={marked ? props.deck.slug : undefined}
      data-translation-hold={
        marked && props.cover !== undefined ? '' : undefined
      }
    >
      <CompactSlideCover
        href={props.deck.href}
        name={props.deck.name}
        coverUrl={props.deck.coverUrl}
        previewPages={props.deck.previewPages}
        loading={props.cover}
      />
      <div className="timeline-card-head">
        <DeckMeta
          lang={props.lang}
          authorHref={props.deck.authorHref}
          handle={props.deck.handle}
          authorAvatarUrl={props.deck.authorAvatarUrl}
          source={props.deck.source}
          citedBy={props.deck.citedBy}
        />
      </div>
      {props.deck.source?.kind === 'community' ? (
        <p className="card-source">
          <span
            className={`community-mark community-mark-${props.deck.source.color}`}
            aria-hidden="true"
          ></span>
          <a href={props.deck.source.href}>{props.deck.source.name}</a>
        </p>
      ) : null}
    </div>
  )
}
