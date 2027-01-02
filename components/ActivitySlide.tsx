'use client'

import { createSignal, onCleanup, onMount } from '@barefootjs/client'
import { activityText } from '../src/activity/activity-text'
import type { DaySlideView } from '../src/activity/day-view'
import type { Lang } from '../src/site/i18n'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { pendingDeletes, watchRemoval } from '../src/sticky-notes/undo-store'
import { ActivityMemo } from './ActivityMemo'
import { CompactSlideCover } from './CompactSlideCover'

/** A slide of a day, and under it what was done with it (F54-AC5, F54-AC6). */
export function ActivitySlide(props: {
  shown: DaySlideView
  lang: Lang
  /** How wide its cover is shown. */
  sizes: string
  /** Whether it is the first cover of the page. */
  first: boolean
}) {
  const t = activityText[props.lang]
  // The compiler goes through nothing but a list, and starts the parts of one only
  // where they are its rows and it stands in no condition.
  const dots = props.shown.under.kind === 'count' ? props.shown.under.notes : []
  const memos =
    props.shown.under.kind === 'memos' ? props.shown.under.memos : []
  const notes = [...dots, ...memos.map(({ id }) => id)]
  // It goes with the last of its notes, and comes back with one of them.
  const [removed, setRemoved] = createSignal(0)
  const stops: (() => void)[] = []
  onMount(() => {
    // The notes on slides that can be opened are deleted on the page of those.
    if (props.shown.slide.kind === 'open') return
    for (const id of notes)
      stops.push(
        watchRemoval(pendingDeletes(deleteStickyNote), id, (isRemoved) =>
          setRemoved(removed() + (isRemoved ? 1 : -1)),
        ),
      )
  })
  onCleanup(() => {
    for (const stop of stops) stop()
  })
  return (
    <li
      className="day-slide"
      data-colours={props.shown.colours}
      hidden={notes.length > 0 && removed() === notes.length}
    >
      {props.shown.slide.kind === 'open' ? (
        <CompactSlideCover
          href={props.shown.slide.href}
          name={props.shown.slide.title}
          coverUrl={null}
          small={{
            speaker: props.shown.slide.speaker,
            event: props.shown.slide.event,
            translated: props.shown.slide.translated,
            cover: props.shown.slide.cover,
            own: props.shown.slide.ownCover,
            sizes: props.sizes,
            colours: props.shown.colours,
            first: props.first,
          }}
          previewPages={props.shown.slide.previewPages}
        />
      ) : (
        <div className="slide day-gone">
          <div className="slide-face">
            <p>{t.gone}</p>
            {props.shown.slide.kind === 'gone' && (
              <p>{props.shown.slide.title}</p>
            )}
            {props.shown.slide.kind === 'gone' && props.shown.slide.author && (
              <p>{props.shown.slide.author}</p>
            )}
          </div>
        </div>
      )}
      <div className="day-under">
        {props.shown.under.kind === 'count' && (
          <p className="day-count">
            <span className="visually-hidden">
              {t.noted(notes.length - removed())}
            </span>
            {dots.map((id, n) => (
              <i
                key={id}
                aria-hidden="true"
                hidden={n >= notes.length - removed()}
              />
            ))}
          </p>
        )}
        <ul hidden={memos.length === 0}>
          {memos.map((memo) => (
            <ActivityMemo
              key={memo.id}
              id={memo.id}
              text={memo.text}
              marked={memo.marked}
              closed={props.shown.slide.kind !== 'open'}
              lang={props.lang}
            />
          ))}
        </ul>
        {(props.shown.under.kind === 'published' ||
          props.shown.under.kind === 'wrote') && (
          <p>{t[props.shown.under.kind]}</p>
        )}
      </div>
    </li>
  )
}
