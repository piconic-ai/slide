'use client'

import { FACE_SHOWN, faceSizes, faceSrcset } from '../src/profile/face-size'
import {
  createMutation,
  createSignal,
  http,
  onCleanup,
  onMount,
} from '@barefootjs/client'
import {
  followingNow,
  followPromptKind,
  followRequest,
  type FollowKind,
  type FollowRequest,
} from '../src/site/home-follow'
import { HOME_SIGN_IN_PATH } from '../src/site/home-shape'
import type { HomeDiscover } from '../src/site/home-discover'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import type { CarouselKind } from '../src/site/home-timeline'

interface HomeCarouselProps {
  lang: Lang
  kind: CarouselKind
  discover?: HomeDiscover | null
  /** Called after a follow or an unfollow was saved (F44-AC26). */
  onFollowChange?: () => void
}

/** The id of a carousel's track, which its arrows slide. */
const trackId = (kind: CarouselKind) => `home-carousel-${kind}`

/** Slides a carousel's track by most of its width, to either side. */
const slide = (kind: CarouselKind, by: number) => {
  const track = document.getElementById(trackId(kind))
  if (!track) return
  track.scrollBy({ left: by * track.clientWidth * 0.8, behavior: 'smooth' })
}

/**
 * The discovery row between slides. Every card opens its page; people
 * and communities can also be followed in place.
 */
export function HomeCarousel(props: HomeCarouselProps) {
  // What each press saved, by the card's key (`kind:handle`): true for a
  // follow, false for an unfollow; and the key of the one being sent. A
  // card's button is drawn here, not in a component of its own: a component
  // inside a loop is not hydrated.
  const [followed, setFollowed] = createSignal<Record<string, boolean>>({})
  const [pending, setPending] = createSignal<string | null>(null)
  const t = homeText[props.lang]
  let request: FollowRequest
  let generation = 0
  let restorePending = false
  const [, write] = createMutation(() =>
    http.post<{ following: boolean }>(
      request.path,
      new URLSearchParams(request.fields),
      {
        headers: { Accept: 'application/json' },
      },
    ),
  )
  function leave() {
    if (pending() !== null) restorePending = true
    generation++
  }
  function restore(event: PageTransitionEvent) {
    // A frozen page cannot know whether the server accepted its pending form.
    if (event.persisted && restorePending) window.location.reload()
  }
  onMount(() => {
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restore)
  })
  onCleanup(() => {
    generation++
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('pageshow', restore)
  })
  const press = async (kind: FollowKind, handle: string, initial: boolean) => {
    if (pending() !== null) return
    const key = `${kind}:${handle}`
    const current = generation
    request = followRequest(
      kind,
      handle,
      followingNow(followed(), key, initial),
    )
    setPending(key)
    try {
      const result = await write()
      if (generation !== current || typeof result?.following !== 'boolean')
        return
      setFollowed({ ...followed(), [key]: result.following })
      props.onFollowChange?.()
    } catch {
      // The previous label remains available for another attempt.
    } finally {
      if (generation === current) setPending(null)
    }
  }
  return (
    <section
      className="timeline-carousel-body"
      aria-labelledby={`${trackId(props.kind)}-title`}
    >
      <div className="carousel-head">
        <h2 className="carousel-title" id={`${trackId(props.kind)}-title`}>
          {t.carouselTitles[props.kind]}
        </h2>
        <button
          type="button"
          className="icon-link"
          aria-label={t.carouselPrev}
          onClick={() => slide(props.kind, -1)}
        >
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M15 6l-6 6 6 6"></path>
            </svg>
          </span>
        </button>
        <button
          type="button"
          className="icon-link"
          aria-label={t.carouselNext}
          onClick={() => slide(props.kind, 1)}
        >
          <span>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M9 6l6 6-6 6"></path>
            </svg>
          </span>
        </button>
      </div>
      {props.kind === 'gatherings' ? (
        <ul className="carousel-track" id={trackId('gatherings')}>
          {(props.discover?.gatherings ?? []).map((gathering) => (
            <li
              key={gathering.href}
              className="carousel-card carousel-card-gathering"
            >
              <a
                className="carousel-card-body gathering-link"
                href={gathering.href}
              >
                <strong className="gathering-title">{gathering.title}</strong>
                <span className="carousel-sub">
                  {gathering.communityName
                    ? `${gathering.communityName} · `
                    : ''}
                  {t.gatheringSlideCount(gathering.slideCount)}
                </span>
                <ul className="gathering-samples">
                  {gathering.sampleTitles.map((title, index) => (
                    <li key={index}>{title}</li>
                  ))}
                </ul>
                <span className="gathering-open">
                  {t.openGathering} <span aria-hidden="true">→</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : props.kind === 'people' ? (
        <ul className="carousel-track" id={trackId('people')}>
          {(props.discover?.people ?? []).map((person) => (
            <li key={person.handle} className="carousel-card">
              <div className="carousel-card-body">
                <a className="carousel-card-link" href={person.href}>
                  <span
                    className="carousel-face carousel-face-person"
                    aria-hidden="true"
                  >
                    {person.initial}
                    {person.avatarUrl ? (
                      <img
                        data-cover
                        src={person.avatarUrl}
                        srcset={faceSrcset(person.avatarUrl)}
                        sizes={faceSizes(FACE_SHOWN.list)}
                        alt=""
                        loading="lazy"
                        referrerpolicy="no-referrer"
                      />
                    ) : null}
                  </span>
                  <span className="carousel-names">
                    <span className="carousel-name">{person.name}</span>
                    <span className="carousel-sub">@{person.handle}</span>
                  </span>
                </a>
                {props.discover?.signedIn ? (
                  <span className="follow-form">
                    <button
                      type="button"
                      className="button-secondary"
                      aria-label={
                        followingNow(
                          followed(),
                          'person:' + person.handle,
                          person.following,
                        )
                          ? t.unfollowOf(`@${person.handle}`)
                          : person.followsYou
                            ? t.followBackOf(`@${person.handle}`)
                            : t.followOf(`@${person.handle}`)
                      }
                      aria-pressed={
                        followingNow(
                          followed(),
                          'person:' + person.handle,
                          person.following,
                        )
                          ? 'true'
                          : 'false'
                      }
                      disabled={pending() !== null}
                      onClick={() =>
                        press('person', person.handle, person.following)
                      }
                    >
                      {followingNow(
                        followed(),
                        'person:' + person.handle,
                        person.following,
                      )
                        ? t.following
                        : person.followsYou
                          ? t.followBack
                          : t.follow}
                    </button>
                  </span>
                ) : (
                  <span className="follow-form">
                    <a
                      className="button-secondary"
                      href={HOME_SIGN_IN_PATH}
                      data-login-prompt={followPromptKind('person')}
                      aria-haspopup="dialog"
                      aria-label={t.followOf(`@${person.handle}`)}
                    >
                      {t.follow}
                    </a>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <ul className="carousel-track" id={trackId('communities')}>
          {(props.discover?.communities ?? []).map((community) => (
            <li
              key={community.handle}
              className="carousel-card carousel-card-community"
            >
              <div className="carousel-card-body">
                <a className="carousel-card-link" href={community.href}>
                  {community.logo.kind === 'image' ? (
                    <img
                      className="carousel-face carousel-face-logo"
                      src={community.logo.url}
                      alt=""
                      width="48"
                      height="48"
                    />
                  ) : (
                    <span
                      className={`carousel-face carousel-face-logo ${community.logo.className}`}
                      aria-hidden="true"
                    >
                      {community.logo.letter}
                    </span>
                  )}
                  <span className="carousel-names">
                    <span className="carousel-name">{community.name}</span>
                  </span>
                </a>
                <p className="carousel-description">{community.description}</p>
                {props.discover?.signedIn ? (
                  <span className="follow-form">
                    <button
                      type="button"
                      className="button-secondary"
                      aria-label={
                        followingNow(
                          followed(),
                          'community:' + community.handle,
                          false,
                        )
                          ? t.unfollowOf(community.name)
                          : t.followOf(community.name)
                      }
                      aria-pressed={
                        followingNow(
                          followed(),
                          'community:' + community.handle,
                          false,
                        )
                          ? 'true'
                          : 'false'
                      }
                      disabled={pending() !== null}
                      onClick={() =>
                        press('community', community.handle, false)
                      }
                    >
                      {followingNow(
                        followed(),
                        'community:' + community.handle,
                        false,
                      )
                        ? t.following
                        : t.follow}
                    </button>
                  </span>
                ) : (
                  <span className="follow-form">
                    <a
                      className="button-secondary"
                      href={HOME_SIGN_IN_PATH}
                      data-login-prompt={followPromptKind('community')}
                      aria-haspopup="dialog"
                      aria-label={t.followOf(community.name)}
                    >
                      {t.follow}
                    </a>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
