'use client'

import {
  createEffect,
  createMemo,
  createQuery,
  createSignal,
  http,
  untrack,
} from '@barefootjs/client'
import type { HomeDiscover } from '../src/site/home-discover'
import {
  NOTHING_YET,
  deckAfterOf,
  deckMoreQuery,
  receive,
  type MoreList,
} from '../src/site/home-more'
import {
  HOME_SIGN_IN_PATH,
  homeTabId,
  type HomeTab,
} from '../src/site/home-shape'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import {
  HOME_TIMELINE_FIRST,
  timelineSegments,
  timelineInitialQuery,
  initialTimelineReply,
  type CarouselKind,
} from '../src/site/home-timeline'
import { followListStale, followVersioned } from '../src/site/home-follow'
import { HomeTimelineCard, type TimelineDeck } from './HomeTimelineCard'
import { HomeCarousel } from './HomeCarousel'

interface HomeTimelineProps {
  /** The page's language, for the messages and the dates. */
  lang: Lang
  /** Which tab's list this is: every public slide, or the followed ones. */
  scope: 'all' | 'following'
  initial?: readonly TimelineDeck[]
  signedOut?: boolean
  /**
   * Whether its tab is the chosen one. Leaving the tab drops the cards "show
   * more" added, so coming back starts from the first (F44-AC16).
   */
  active?: boolean
  /**
   * The carousel data, for the "all" timeline. It arrives independently of
   * the slides; until then each carousel's place is held.
   */
  discover?: HomeDiscover
  /** Whether the carousel data could not be read: no place is held then. */
  discoverFailed?: boolean
  /**
   * How many follows and unfollows were saved on the page. The "following"
   * timeline asks for its list again, once, when its tab is in view with a
   * count other than the one it asked at (F44-AC26).
   */
  followChanges?: number
  /** Called after the carousels saved a follow or an unfollow. */
  onFollowChange?: () => void
  /** Moves to another tab, for the button that leads there. */
  onShow?: (tab: HomeTab) => void
}

/** The placeholders drawn while the first slides are on their way. */
const PLACES = Array.from({ length: HOME_TIMELINE_FIRST }, (_, index) => index)

/**
 * What a carousel's place shows: its carousel, an empty place of its height
 * while the carousel data is on its way, or nothing.
 */
type CarouselPlace = 'shown' | 'held' | 'none'

/**
 * The top page's one timeline (F44): the public slides, newest first, in
 * two columns where there is room and in one where there is not, or the
 * slides of the people and communities the visitor follows, as one list.
 * The "all" timeline has its carousels set among the first slides
 * (src/site/home-timeline.ts); what "show more" adds has none (F44-AC16).
 * The first public cards come with the page (F44-AC35), with a place of
 * each carousel's height between them, so nothing moves when the carousels
 * and the answer to whether more slides stand after them come (F44-AC36).
 *
 * No place is held for slides that did not come: the list is as long as
 * what came (F44-AC9). A visitor who is not signed in, for whom the
 * "following" answer is null, gets what following does and a way to sign in
 * (F44-AC8). Nothing is loaded by scrolling: the list goes on when "show
 * more" is pressed (F44-AC25).
 */
export function HomeTimeline(props: HomeTimelineProps) {
  // The first slides, or, once "show more" is pressed, the ones after the
  // last shown (src/site/home-more.ts).
  const [after, setAfter] = createSignal<string | null>(null)
  // The slides that came with the page, cut where the carousels stand.
  const segments = createMemo(() => timelineSegments(props.initial ?? []))
  // The follow count the list was asked at.
  const [askedAt, setAskedAt] = createSignal(props.followChanges ?? 0)
  const [answer, load] = createQuery<TimelineDeck[] | null | undefined>(
    () =>
      http.get<TimelineDeck[] | null>(
        followVersioned(
          `${props.scope === 'all' ? '/api/public/slides' : '/api/home/following-slides'}${after() ?? timelineInitialQuery(props.initial)}`,
          askedAt(),
        ),
      ),
    { initial: initialTimelineReply(props.initial, props.signedOut === true) },
  )
  const [shown, setShown] = createSignal<MoreList<TimelineDeck>>({
    ...NOTHING_YET,
    first: props.initial,
  })
  createEffect(() => {
    const came = answer()
    if (came === undefined) return
    // Signed out (a session that ran out): drop what was shown and added,
    // so only the prompt stays (F44-AC8).
    if (came === null) {
      setShown(NOTHING_YET)
      return
    }
    setShown(
      receive(
        untrack(() => shown()),
        came,
        (() => {
          const query = untrack(() => after())
          return query === null
            ? {
                kind: 'first' as const,
                shown: HOME_TIMELINE_FIRST,
                initial: props.initial,
              }
            : { kind: 'more' as const, query }
        })(),
      ),
    )
  })
  createEffect(() => {
    if (props.active === true) setAfter(null)
  })
  // A follow saved while this list was out of view: start again from the
  // first page once it is in view (F44-AC26).
  createEffect(() => {
    const changes = props.followChanges ?? 0
    if (props.scope !== 'following') return
    if (!followListStale(changes, askedAt(), props.active === true)) return
    // The address changes with the count, so the list is asked for anew.
    setAfter(null)
    setAskedAt(changes)
  })
  // Set on the client only: the request never runs on the server.
  const [failed, setFailed] = createSignal(false)
  createEffect(() => setFailed(load.error() !== undefined))
  const firstCame = createMemo(() => shown().first !== undefined)
  const signedOut = createMemo(() => answer() === null)
  // A failure ends the wait, so the note stands alone and not over placeholders.
  const waiting = createMemo(() => !signedOut() && !failed() && !firstCame())
  // A failure to read more, not of the first cards read again behind them.
  const moreFailed = createMemo(
    () => firstCame() && failed() && after() !== null,
  )
  const decks = createMemo(() => [
    ...(shown().first ?? []),
    ...shown().added.flatMap((added) => added.cards),
  ])
  // The slides after those that came with the page: all of "following",
  // and what "show more" added.
  const later = createMemo(() => decks().slice(props.initial?.length ?? 0))
  const place = (kind: CarouselKind): CarouselPlace => {
    if (props.scope !== 'all' || props.initial === undefined) return 'none'
    if (props.discover === undefined)
      return props.discoverFailed === true ? 'none' : 'held'
    const cards =
      kind === 'gatherings'
        ? (props.discover.gatherings ?? [])
        : props.discover[kind]
    return cards.length > 0 ? 'shown' : 'none'
  }
  const places = createMemo(() => ({
    gatherings: place('gatherings'),
    people: place('people'),
    communities: place('communities'),
  }))
  const empty = createMemo(
    () =>
      decks().length === 0 &&
      places().gatherings === 'none' &&
      places().people === 'none' &&
      places().communities === 'none',
  )
  const message = createMemo(() =>
    failed() && after() === null
      ? homeText[props.lang].failed
      : firstCame() && decks().length === 0
        ? props.scope === 'all'
          ? homeText[props.lang].allEmpty
          : homeText[props.lang].followingEmpty
        : '',
  )
  const showMore = () => {
    const last = decks().at(-1)
    if (last) setAfter(deckMoreQuery(deckAfterOf(last)))
  }
  const t = homeText[props.lang]
  const tabId = homeTabId(props.scope)
  return (
    <div className="home-timeline">
      {waiting() ? (
        <ul
          aria-busy="true"
          className="timeline-list timeline-loading"
          aria-labelledby={tabId}
        >
          {PLACES.map((index) => (
            <li key={index} className="timeline-card">
              <span className="card-cover">
                <span className="deck-cover"></span>
              </span>
              <div className="timeline-card-head">
                <p className="card-meta">&nbsp;</p>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      <ul className="timeline-list" aria-labelledby={tabId} hidden={empty()}>
        {segments()[0].map((entry) => (
          <li key={entry.deck.href} className="timeline-card">
            <HomeTimelineCard
              deck={entry.deck}
              lang={props.lang}
              cover={entry.cover}
            />
          </li>
        ))}
        {places().gatherings !== 'none' ? (
          <li
            className={
              places().gatherings === 'held'
                ? 'timeline-carousel timeline-carousel-gatherings timeline-carousel-held'
                : 'timeline-carousel timeline-carousel-gatherings'
            }
            aria-hidden={places().gatherings === 'held' ? 'true' : undefined}
          >
            {places().gatherings === 'shown' ? (
              <HomeCarousel
                lang={props.lang}
                kind="gatherings"
                discover={props.discover}
                onFollowChange={props.onFollowChange}
              />
            ) : null}
          </li>
        ) : null}
        {segments()[1].map((entry) => (
          <li key={entry.deck.href} className="timeline-card">
            <HomeTimelineCard
              deck={entry.deck}
              lang={props.lang}
              cover={entry.cover}
            />
          </li>
        ))}
        {places().people !== 'none' ? (
          <li
            className={
              places().people === 'held'
                ? 'timeline-carousel timeline-carousel-people timeline-carousel-held'
                : 'timeline-carousel timeline-carousel-people'
            }
            aria-hidden={places().people === 'held' ? 'true' : undefined}
          >
            {places().people === 'shown' ? (
              <HomeCarousel
                lang={props.lang}
                kind="people"
                discover={props.discover}
                onFollowChange={props.onFollowChange}
              />
            ) : null}
          </li>
        ) : null}
        {segments()[2].map((entry) => (
          <li key={entry.deck.href} className="timeline-card">
            <HomeTimelineCard
              deck={entry.deck}
              lang={props.lang}
              cover={entry.cover}
            />
          </li>
        ))}
        {places().communities !== 'none' ? (
          <li
            className={
              places().communities === 'held'
                ? 'timeline-carousel timeline-carousel-communities timeline-carousel-held'
                : 'timeline-carousel timeline-carousel-communities'
            }
            aria-hidden={places().communities === 'held' ? 'true' : undefined}
          >
            {places().communities === 'shown' ? (
              <HomeCarousel
                lang={props.lang}
                kind="communities"
                discover={props.discover}
                onFollowChange={props.onFollowChange}
              />
            ) : null}
          </li>
        ) : null}
        {segments()[3].map((entry) => (
          <li key={entry.deck.href} className="timeline-card">
            <HomeTimelineCard
              deck={entry.deck}
              lang={props.lang}
              cover={entry.cover}
            />
          </li>
        ))}
        {later().map((deck) => (
          <li key={deck.href} className="timeline-card">
            <HomeTimelineCard deck={deck} lang={props.lang} />
          </li>
        ))}
      </ul>
      {waiting() ? (
        <p className="visually-hidden" role="status">
          {t.loading}
        </p>
      ) : null}
      {failed() && message() !== '' ? (
        <div className="home-timeline-note" role="status">
          <p>{message()}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => load()}
          >
            {t.retry}
          </button>
        </div>
      ) : null}
      {!failed() && message() !== '' ? (
        <div className="home-timeline-note" role="status">
          <p>{message()}</p>
          {props.scope === 'following' ? (
            <button
              type="button"
              className="button-secondary"
              onClick={() => props.onShow?.('all')}
            >
              {t.showAll}
            </button>
          ) : null}
        </div>
      ) : null}
      {signedOut() ? (
        <div className="home-timeline-note home-prompt" role="status">
          <p className="home-prompt-title">{t.followingPromptTitle}</p>
          <p>{t.followingPromptBody}</p>
          <a className="button-primary" href={HOME_SIGN_IN_PATH}>
            {t.signInToFollow}
          </a>
          <button
            type="button"
            className="button-secondary"
            onClick={() => props.onShow?.('all')}
          >
            {t.showAll}
          </button>
        </div>
      ) : null}
      {firstCame() && !signedOut() && shown().more && !moreFailed() ? (
        <button
          type="button"
          className="button-secondary home-more"
          disabled={load.isPending()}
          onClick={() => showMore()}
        >
          {t.more}
        </button>
      ) : null}
      {moreFailed() ? (
        <div className="home-more-note" role="status">
          <p>{t.moreFailed}</p>
          <button
            type="button"
            className="button-secondary"
            onClick={() => load()}
          >
            {t.retry}
          </button>
        </div>
      ) : null}
    </div>
  )
}
