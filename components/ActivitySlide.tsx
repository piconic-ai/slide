'use client'

import { createSignal } from '@barefootjs/client'
import { activityText } from '../src/activity/activity-text'
import type { DaySlideView } from '../src/activity/day-view'
import type { Lang } from '../src/site/i18n'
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
  const dots = Array.from(
    {
      length: props.shown.under.kind === 'count' ? props.shown.under.notes : 0,
    },
    (_, n) => n,
  )
  const memos =
    props.shown.under.kind === 'memos' ? props.shown.under.memos : []
  // It goes with the last of its notes, and comes back with one of them.
  const [removed, setRemoved] = createSignal(0)
  return (
    <li
      className="day-slide"
      data-colours={props.shown.colours}
      hidden={memos.length > 0 && removed() === memos.length}
    >
      {props.shown.slide.kind === 'open' ? (
        <CompactSlideCover
          href={props.shown.slide.href}
          name={props.shown.slide.title}
          coverUrl={null}
          small={{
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
              {t.noted(props.shown.under.notes)}
            </span>
            {dots.map((n) => (
              <i key={n} aria-hidden="true" />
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
              onRemoved={(isRemoved) =>
                setRemoved(removed() + (isRemoved ? 1 : -1))
              }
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
