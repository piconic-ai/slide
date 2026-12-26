/** @jsxImportSource hono/jsx */
import { Poster } from '@/components/Poster'
import { communityHref } from '../communities/community'
import { headingOf } from '../links/link-heading'
import type { PosterSlide } from '../site/home-posters'
import { messages, type Lang } from '../site/i18n'
import { nameWidth } from '../site/name-width'
import { eventHref } from './viewer-events-frame'
import type { ViewerTalks } from './viewer-talks'

const text = messages({
  ja: {
    sameEvent: (event: string) => `${event} のほかの発表`,
    sameCommunity: (community: string) => `${community} のほかのイベントの発表`,
  },
  en: {
    sameEvent: (event: string) => `Other talks at ${event}`,
    sameCommunity: (community: string) =>
      `Talks at other events of ${community}`,
  },
})

/**
 * One section: a poster, as the top page has them (F24-AC54). Its name is the
 * way to the whole, and what the slides under it are is said only to those who
 * hear the page. With no slide it holds nothing at all, the name included
 * (F24-AC44). Its place stays, so /share.js can put a fresh one there after a
 * reader mutes or releases an author, as it does the citations.
 */
const section = (
  name: 'same-event' | 'same-community',
  gathering: Readonly<{ title: string; href: string; label: string }> | null,
  slides: readonly PosterSlide[],
) => (
  <div class="posters" data-reader-lists={name}>
    {gathering && slides.length > 0 && (
      <Poster
        poster={{
          title: gathering.title,
          width: nameWidth(gathering.title),
          href: gathering.href,
          slides,
        }}
        place="slide"
        label={gathering.label}
      />
    )}
  </div>
)

/**
 * Where the viewer shows, under everything else, the other talks of the
 * same event (D-56 decides whether this section stands).
 */
export const viewerSameEventFrame = (
  { event, sameEvent }: ViewerTalks,
  lang: Lang,
) => {
  const title = event && headingOf(event)
  return section(
    'same-event',
    event && title
      ? {
          title,
          href: eventHref(event),
          label: text[lang].sameEvent(title),
        }
      : null,
    sameEvent,
  )
}

/**
 * Where the viewer shows, under the same event's section, the talks of the
 * same community's other events, and, when the event has too few talks for
 * a section of its own, the event's talks first.
 */
export const viewerSameCommunityFrame = (
  { event, sameCommunity }: ViewerTalks,
  lang: Lang,
) => {
  const community = event?.community ?? null
  return section(
    'same-community',
    community && {
      title: community.name,
      href: communityHref(community.handle),
      label: text[lang].sameCommunity(community.name),
    },
    sameCommunity,
  )
}
