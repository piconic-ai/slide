/** @jsxImportSource hono/jsx */
import { Poster } from '@/components/Poster'
import { communityHref } from '../communities/community'
import { headingOf } from '../links/link-heading'
import type { ShownSlide } from '../site/shown-slide'
import { messages, type Lang } from '../site/i18n'
import {
  type KeptWords,
  type ShownWords,
  shownWords,
} from '../translations/shown-words'
import { eventHref } from './viewer-event'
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
  gathering: Readonly<{ name: ShownWords; href: string }> | null,
  labelOf: (name: string) => string,
  slides: readonly ShownSlide[],
) => {
  if (!gathering || slides.length === 0)
    return <div class="posters" data-reader-lists={name}></div>
  const {
    href,
    name: { text: title, original },
  } = gathering
  return (
    <div class="posters" data-reader-lists={name}>
      <Poster
        poster={{ title, original, href, slides }}
        place="slide"
        label={labelOf(title)}
        ownLabel={original && labelOf(original)}
      />
    </div>
  )
}

/**
 * Where the viewer shows, under everything else, the other talks of the
 * same event (D-56 decides whether this section stands).
 */
export const viewerSameEventFrame = (
  { event, sameEvent }: ViewerTalks,
  lang: Lang,
  words?: KeptWords,
) => {
  const heading = event && headingOf(event)
  return section(
    'same-event',
    event && heading
      ? { name: shownWords(heading, words), href: eventHref(event) }
      : null,
    text[lang].sameEvent,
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
  words?: KeptWords,
) => {
  const community = event?.community ?? null
  return section(
    'same-community',
    community && {
      name: shownWords(community.name, words),
      href: communityHref(community.handle),
    },
    text[lang].sameCommunity,
    sameCommunity,
  )
}

/** The names over those of these sections that have slides. */
export const viewerTalksNames = ({
  event,
  sameEvent,
  sameCommunity,
}: ViewerTalks) => [
  ...(event && sameEvent.length ? [headingOf(event)] : []),
  ...(event?.community && sameCommunity.length ? [event.community.name] : []),
]
