'use client'

import { routeOf } from '@/zero/shared'
import { createSignal, onMount } from '@barefootjs/client'
import { activityText } from '../src/activity/activity-text'
import {
  activityPath,
  DAYS_STEP,
  KINDS,
  type ActivityQuery,
} from '../src/activity/query'
import type { Lang } from '../src/site/i18n'
import { Button } from './ui/button'
import { Input } from './ui/input'

/** The name of the page, which gives way to the search, and the kinds (F54-AC20, F54-AC11). */
export function ActivityHead(props: { lang: Lang; query: ActivityQuery }) {
  const t = activityText[props.lang]
  const [searching, setSearching] = createSignal(props.query.words !== '')
  let head: HTMLElement | undefined
  let kinds: HTMLElement | undefined
  const focus = (selector: string) =>
    queueMicrotask(() => head?.querySelector<HTMLElement>(selector)?.focus())
  const search = () => {
    setSearching(true)
    focus('input[name="q"]')
  }
  // The link leads to the page without the words. Where none are searched for yet,
  // that is this one, and only what was typed goes.
  const close = (event: MouseEvent) => {
    if (props.query.words !== '') return
    event.preventDefault()
    head?.querySelector('form')?.reset()
    setSearching(false)
    focus('.activity-name button')
  }
  // On a phone the row is longer than the screen.
  onMount(() => {
    const chosen = kinds?.querySelector<HTMLElement>('[aria-current]')
    if (kinds && chosen)
      kinds.scrollLeft =
        chosen.offsetLeft + chosen.offsetWidth / 2 - kinds.clientWidth / 2
  })
  return (
    <div
      className="activity-head"
      ref={(element: HTMLElement) => {
        head = element
      }}
    >
      <div className="activity-name" hidden={searching()}>
        <h1>{t.title}</h1>
        <Button
          type="button"
          variant="outline"
          className="round-button"
          aria-label={t.search}
          onClick={search}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="M15.5 15.5 21 21" />
          </svg>
        </Button>
      </div>
      <form
        className="activity-search"
        role="search"
        method="get"
        action={routeOf('GET /my/activity')}
        hidden={!searching()}
      >
        {props.query.kind !== 'all' && (
          <input type="hidden" name="kind" value={props.query.kind} />
        )}
        <Input
          type="search"
          name="q"
          aria-label={t.search}
          placeholder={t.search}
          value={props.query.words}
        />
        <a
          className="round-button"
          aria-label={t.closeSearch}
          href={activityPath({ ...props.query, words: '', days: DAYS_STEP })}
          onClick={close}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M5 5l14 14M19 5L5 19" />
          </svg>
        </a>
      </form>
      <nav
        className="activity-kinds"
        aria-label={t.kindsLabel}
        ref={(element: HTMLElement) => {
          kinds = element
        }}
      >
        {KINDS.map((kind) => (
          <a
            key={kind}
            href={activityPath({ ...props.query, kind, days: DAYS_STEP })}
            aria-current={kind === props.query.kind ? 'true' : undefined}
          >
            {t.kinds[kind]}
          </a>
        ))}
      </nav>
    </div>
  )
}
