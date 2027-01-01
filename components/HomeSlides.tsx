'use client'

import { routeOf } from '@/zero/shared'
import {
  createEffect,
  createMemo,
  createQuery,
  createSignal,
  http,
  untrack,
} from '@barefootjs/client'
import {
  firstSlides,
  NOT_ASKED,
  receiveSlides,
  type HomeSlide,
  type MoreSlides,
} from '../src/site/home-slides'
import { rememberPress } from '../src/site/home-presses-client'
import { homeText } from '../src/site/home-text'
import type { Lang } from '../src/site/i18n'
import { keepFocus, showInRow } from '../src/site/more-focus-client'
import { onPoster } from '../src/site/more-posters-client'
import type { ReceiveCaps } from '../src/translations/receive-caps'
import { HomeSlideCard } from './HomeSlideCard'
import { ListTitles } from './ListTitles'
import { Button } from './ui/button'

/**
 * The public slides that stand on no poster of the page, the newest first
 * (F44-AC42). They come with the page, one row of the widest screen; a narrower
 * one shows fewer until "show more" is pressed, by CSS alone, so that nothing
 * moves when the script runs (F44-AC48).
 */
export function HomeSlides(props: {
  lang: Lang
  first: readonly HomeSlide[]
  /** Whether others stand after those. */
  more: boolean
  /** What had come after those before the page was read again (F53-AC11). */
  kept?: MoreSlides
  translationCaps?: ReceiveCaps
}) {
  const t = homeText[props.lang]
  const [open, setOpen] = createSignal(props.kept !== undefined)
  const [asked, setAsked] = createSignal<string | null>(null)
  const [list, setList] = createSignal(
    props.kept ?? firstSlides(props.first, props.more),
  )
  const [answer, load] = createQuery<HomeSlide[]>(
    () =>
      http.get<HomeSlide[]>(
        routeOf('GET /api/public/slides', {
          query: {
            ...Object.fromEntries(new URLSearchParams(asked() ?? '')),
            titles: props.lang,
          },
        }),
      ),
    { initial: NOT_ASKED },
  )
  const slides = createMemo(() => [
    ...props.first,
    ...list().added.flatMap((added) => added.slides),
  ])
  let section: HTMLElement | undefined
  let button: HTMLElement | undefined
  /** How many cards stood on the screen before the last press. */
  let stood = 0
  /** Whether the first that the press brought has not been shown yet. */
  let toShow = false
  /** The last request that the address tells of: it may be answered twice. */
  let remembered: string | null = null
  const cards = () => [
    ...(section?.querySelectorAll<HTMLElement>('.slide-list > li') ?? []),
  ]
  /**
   * Makes a change after which there may be no more to ask for. The focus then
   * goes to the first card that came, or to the last one when none did. On a phone
   * it came at the end of a row, which moves on to it.
   */
  const change = (by: () => void) => {
    if (!button) return by()
    keepFocus(button, by, () =>
      (cards()[stood] ?? cards().at(-1))?.querySelector<HTMLElement>('a.slide'),
    )
    queueMicrotask(() => {
      if (toShow && showInRow(cards()[stood])) toShow = false
    })
  }
  createEffect(() => {
    const came = answer()
    const query = untrack(() => asked())
    if (query === null || came === undefined || came === NOT_ASKED) return
    const before = untrack(() => list())
    const standing = new Set(
      [
        ...props.first,
        ...before.added.flatMap((added) =>
          added.query === query ? [] : added.slides,
        ),
      ].map(({ href }) => href),
    )
    const next = receiveSlides(
      before,
      query,
      came,
      (href) => standing.has(href) || onPoster(href),
    )
    change(() => setList(next))
    // All of them stand on posters: go on until there is one to show.
    if (next.next !== null && !next.added.at(-1)?.slides.length)
      setAsked(next.next)
    else if (remembered !== query) {
      // Once they are here: what the posters show by then counts.
      remembered = query
      rememberPress('slides', section)
    }
  })
  // Set on the client only: the request never runs on the server.
  const [failed, setFailed] = createSignal(false)
  createEffect(() => setFailed(load.error() !== undefined))
  const press = (event: MouseEvent) => {
    if (load.isPending()) return
    button = event.currentTarget as HTMLElement
    stood = cards().filter((card) => card.getClientRects().length > 0).length
    toShow = true
    change(() => setOpen(true))
    if (failed()) load()
    else if (list().next) setAsked(list().next)
    // It only showed the rest of the first ones.
    else rememberPress('slides', section)
  }
  return (
    <section
      className="home-slides home-band"
      aria-labelledby="home-slides-title"
      data-open={open() ? '' : undefined}
      data-count={props.first.length}
      data-more={list().next === null ? undefined : ''}
      ref={(element: HTMLElement) => {
        section = element
      }}
    >
      <h2 id="home-slides-title">{t.newSlides}</h2>
      {props.translationCaps ? (
        <ListTitles
          target={props.lang}
          maxSentences={props.translationCaps.maxSentences}
          maxSentenceChars={props.translationCaps.maxSentenceChars}
          maxTotalChars={props.translationCaps.maxTotalChars}
        />
      ) : null}
      <div data-list-panel="">
        <ul
          className="slide-list slide-row"
          aria-labelledby="home-slides-title"
        >
          {slides().map((slide) => (
            <li key={slide.href}>
              <HomeSlideCard slide={slide} />
            </li>
          ))}
        </ul>
      </div>
      <div className="home-more">
        <p role="status">{failed() ? t.moreFailed : ''}</p>
        <Button
          type="button"
          variant="outline"
          aria-busy={/* @client */ load.isPending() ? 'true' : undefined}
          onClick={press}
        >
          {failed() ? t.retry : t.more}
        </Button>
      </div>
    </section>
  )
}
