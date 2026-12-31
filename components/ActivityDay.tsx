'use client'

import { activityText } from '../src/activity/activity-text'
import { dayShape, shownSizes } from '../src/activity/day-shape'
import type { DayView } from '../src/activity/day-view'
import { FACE_SHOWN } from '../src/profile/face-size'
import type { Lang } from '../src/site/i18n'
import { ActivitySlide } from './ActivitySlide'
import { FaceImage } from './FaceImage'

/** One day of what one did, as a poster: its date over the covers (F54-AC3). */
export function ActivityDay(props: {
  day: DayView
  lang: Lang
  /** Whether it is the first of the page, which is the newest day. */
  newest: boolean
  /** Whether the notes are read here, and not only counted. */
  memos: boolean
}) {
  const t = activityText[props.lang]
  const id = 'day-' + props.day.key
  const shape = dayShape(props.day.slides.length, props.newest)
  return (
    <section className="day" aria-labelledby={id}>
      <div className="day-head">
        {/* The first one that "show more" brings is where the focus goes on. */}
        <h2 id={id} tabindex={-1}>
          <time datetime={props.day.key}>
            {props.day.date.before && <small>{props.day.date.before}</small>}
            <span>{props.day.date.day}</span>
            {props.day.date.after && <small>{props.day.date.after}</small>}
          </time>
        </h2>
        {props.day.place && (
          <a
            className="day-place"
            href={props.day.place.href}
            data-own-words={props.day.place.original}
          >
            {props.day.place.name}
          </a>
        )}
      </div>
      <ul
        className={props.memos ? 'day-slides day-memos' : 'day-slides'}
        data-size={shape.size}
        data-few={shape.few ? '' : undefined}
        data-lead={shape.lead ? '' : undefined}
        hidden={props.day.slides.length === 0}
      >
        {props.day.slides.map((shown, n) => (
          <ActivitySlide
            key={shown.key}
            shown={shown}
            lang={props.lang}
            sizes={shownSizes(shape, { memos: props.memos, first: n === 0 })}
            first={props.newest && n === 0}
          />
        ))}
      </ul>
      {props.day.follows.length > 0 && (
        <div className="day-follows">
          <ul>
            {props.day.follows.map((followed) => (
              <li key={followed.href}>
                <a href={followed.href}>
                  <span
                    className={
                      followed.kind === 'person'
                        ? 'person-face'
                        : 'community-logo community-logo-48'
                    }
                    aria-hidden="true"
                    data-own-words={
                      followed.original &&
                      [...followed.original][0]?.toUpperCase()
                    }
                  >
                    {[...followed.name][0]?.toUpperCase()}
                    {followed.picture && (
                      <FaceImage
                        src={followed.picture}
                        shown={FACE_SHOWN.list}
                      />
                    )}
                  </span>
                  <span data-own-words={followed.original}>
                    {followed.name}
                  </span>
                </a>
              </li>
            ))}
          </ul>
          <p>{t.followed}</p>
        </div>
      )}
    </section>
  )
}
