'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import type { Lang } from '../src/site/i18n'
import { postPrefixes, postUrl } from '../src/share/share-links'
import { viewerShareText } from '../src/share/viewer-share-text'
import { connectRelationship } from '../src/share/viewer-relationship-client'
import {
  cardPhase,
  cardSaveEvent,
  freshCard,
} from '../src/sticky-notes/end-card'
import { writeCardMemo } from '../src/sticky-notes/end-card-client'
import { cardText } from '../src/sticky-notes/end-card-text'
import { stickyText } from '../src/sticky-notes/viewer-text'
import { STICKY_COLORS, type StickyColor } from '../src/sticky-notes/note-rules'

interface ViewerEndCardProps {
  lang: Lang
  title: string
  url: string
  slide: string
  handle: string
  avatar: string | null
  follow: boolean
  endpoint: string | null
}

export function ViewerEndCard(props: ViewerEndCardProps) {
  const t = cardText[props.lang]
  const notes = stickyText[props.lang]
  const share = viewerShareText[props.lang]
  const post = postPrefixes(props.title)
  const [open, setOpen] = createSignal(false)
  const [color, setColor] = createSignal<StickyColor>('yellow')
  const [url, setUrl] = createSignal(props.url)
  const [slide, setSlide] = createSignal(props.slide)
  const [following, setFollowing] = createSignal(false)
  const [error, setError] = createSignal('')
  const [saved, setSaved] = createSignal(false)
  let root: HTMLElement | undefined
  let viewer: HTMLElement | null = null
  let previous: Element | null
  let dismissed = false
  let returning = false
  let arm: ReturnType<typeof setTimeout> | undefined
  let debounce: ReturnType<typeof setTimeout> | undefined
  let watch: MutationObserver | undefined
  let card = { state: freshCard(1) }
  let relation: ReturnType<typeof connectRelationship>
  const memo = () => root?.querySelector('textarea')!
  function requireLogin(event: Event) {
    if (props.endpoint) return false
    event.preventDefault()
    root
      ?.querySelector<HTMLAnchorElement>('[data-login-prompt="card"]')
      ?.click()
    return true
  }

  function finishWrite(
    session: typeof card,
    sent: typeof card.state.draft,
    outcome: Awaited<ReturnType<typeof writeCardMemo>>,
  ) {
    if (outcome.kind === 'login') {
      const page = session.state.page
      const path = new URL(props.url).pathname + (page === 1 ? '' : '/' + page)
      location.assign('/login?to=' + encodeURIComponent(path + '?sticky=card'))
      return
    }
    if (outcome.kind !== 'saved') {
      session.state = cardSaveEvent(session.state, outcome).state
      if (session === card)
        setError(outcome.kind === 'gone' ? notes.gone : notes.changeError)
      return
    }
    const step = cardSaveEvent(session.state, {
      kind: 'saved',
      value: { ...sent, id: outcome.id },
    })
    session.state = step.state
    root?.dispatchEvent(new CustomEvent('sticky-note-saved', { bubbles: true }))
    if (session === card && step.action.kind === 'none') {
      setError('')
      setSaved(true)
    }
    return step
  }

  async function flush() {
    const session = card
    clearTimeout(debounce)
    if (!props.endpoint) return
    let step: ReturnType<typeof cardSaveEvent> | undefined = cardSaveEvent(
      session.state,
      { kind: 'flush' },
    )
    while (step) {
      session.state = step.state
      const { action } = step
      if (action.kind === 'error' && session === card) setError(notes.tooLong)
      if (action.kind !== 'create' && action.kind !== 'update') return
      const sent = session.state.draft
      step = finishWrite(
        session,
        sent,
        await writeCardMemo(props.endpoint, action),
      )
    }
  }
  function edit(note: string, selected: StickyColor) {
    card.state = cardSaveEvent(card.state, {
      kind: 'edit',
      draft: { note, color: selected },
    }).state
    setColor(selected)
    setSaved(false)
    setError('')
    clearTimeout(debounce)
    debounce = setTimeout(() => void flush(), 700)
  }
  function hide() {
    if (!open()) return
    void flush()
    setOpen(false)
    viewer?.removeAttribute('data-end-card-open')
    if (previous instanceof HTMLElement && previous.isConnected)
      previous.focus()
  }
  function close() {
    dismissed = true
    hide()
  }
  function show(page: number) {
    returning = false
    arm = undefined
    card = { state: freshCard(page) }
    memo().value = ''
    setColor('yellow')
    setError('')
    setSaved(false)
    previous = document.activeElement
    setOpen(true)
    // A backdrop filter does not blur what a cross-origin frame draws in every
    // browser, so the slides' frame is blurred by the viewer itself too.
    viewer?.setAttribute('data-end-card-open', '')
    queueMicrotask(() => root?.focus())
  }
  // The slides' frame itself is what goes fullscreen, so the card (a sibling)
  // could not be seen over it; the card waits until the reader leaves.
  const fullscreen = () =>
    // iPhone Safari has no Fullscreen API: the property is undefined there.
    document.fullscreenElement != null ||
    viewer?.querySelector('[data-pseudo-fullscreen]') != null
  function refresh() {
    const path = viewer?.dataset.currentSlide
    const base = new URL(props.url)
    const page = path === base.pathname ? 1 : Number(path?.split('/').at(-1))
    if (path) {
      setUrl(new URL(path, base).href)
      setSlide(path)
    }
    const phase = fullscreen()
      ? 'hide'
      : cardPhase(page, Number(viewer?.dataset.slideTotal), dismissed, open())
    if (phase === 'hide') {
      clearTimeout(arm)
      arm = undefined
      hide()
    } else if (phase === 'arm' && arm === undefined) {
      if (returning) show(page)
      else arm = setTimeout(() => show(page), 1000)
    }
  }
  function escape(event: KeyboardEvent) {
    if (
      event.key === 'Escape' &&
      !event.isComposing &&
      open() &&
      !document.querySelector('dialog[open]')
    )
      close()
  }
  onMount(() => {
    viewer = root?.closest<HTMLElement>('.viewer') ?? null
    const address = new URL(location.href)
    returning = address.searchParams.get('sticky') === 'card'
    if (returning) {
      address.searchParams.delete('sticky')
      history.replaceState(history.state, '', address)
    }
    const link = root?.querySelector<HTMLAnchorElement>('.end-follow a')
    if (link && props.endpoint)
      relation = connectRelationship(
        link,
        { state: 'can-follow', slide: address.pathname, pending: null },
        (value) => setFollowing(value.state !== 'can-follow'),
      )
    viewer?.addEventListener('viewer-page-changed', refresh)
    document.addEventListener('keydown', escape)
    document.addEventListener('fullscreenchange', refresh)
    watch = new MutationObserver(refresh)
    if (viewer)
      watch.observe(viewer, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-pseudo-fullscreen'],
      })
    refresh()
  })
  onCleanup(() => {
    clearTimeout(arm)
    clearTimeout(debounce)
    viewer?.removeEventListener('viewer-page-changed', refresh)
    viewer?.removeAttribute('data-end-card-open')
    document.removeEventListener('keydown', escape)
    document.removeEventListener('fullscreenchange', refresh)
    watch?.disconnect()
    relation?.dispose()
  })
  return (
    <div
      className="end-card"
      role="dialog"
      aria-labelledby="end-card-name"
      tabindex={-1}
      hidden={!open()}
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <span id="end-card-name" className="end-card-name">
        {t.title}
      </span>
      <div className="end-actions">
        {props.follow && (
          <div className="end-follow" hidden={following()}>
            <span className="author-face" aria-hidden="true">
              {props.handle.slice(0, 1)}
              {props.avatar && <img src={props.avatar} alt="" />}
            </span>
            <a
              href={
                '/follows/new?' +
                new URLSearchParams({
                  handle: props.handle,
                  slide: slide(),
                })
              }
              aria-label={t.followName(props.handle)}
              data-login-prompt={props.endpoint ? undefined : 'follow'}
              onClick={(event: MouseEvent) =>
                relation?.activate(event, 'follow', props.handle)
              }
            >
              {t.follow}
            </a>
          </div>
        )}
        <span className="end-share-label">{t.share}</span>
        <div className="end-posts">
          <a
            href={postUrl(post.x, url())}
            aria-label={share.postX}
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3l-5-7.6L5.3 22H2.1l8.4-9.6L1 2h6.5l5.6 7.1L18.9 2ZM17.8 20h1.8L6.6 3.9H4.7z" />
            </svg>
          </a>
          <a
            href={postUrl(post.bluesky, url())}
            aria-label={share.postBluesky}
            target="_blank"
            rel="noopener noreferrer"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M12 10.8C10.8 8.4 7.5 4 4.5 2.1 1.6.2.5 1.1.5 3.5c0 1.2.7 6.9 1.1 8.3.7 2.3 3.4 3 6 2.7-4.5.7-6 2.9-3.4 5.6 4.8 5 6.8-1.2 7.8-4.3 1 3.1 3 9.3 7.8 4.3 2.6-2.7 1.1-4.9-3.4-5.6 2.6.3 5.3-.4 6-2.7.4-1.4 1.1-7.1 1.1-8.3 0-2.4-1.1-3.3-4-1.4-3 1.9-6.3 6.3-7.5 8.7Z" />
            </svg>
          </a>
        </div>
      </div>
      <div className="end-paper" data-color={color()}>
        {!props.endpoint && (
          <a
            hidden
            data-login-prompt="card"
            data-slide={slide()}
            href={'/login?to=' + encodeURIComponent(slide() + '?sticky=card')}
          />
        )}
        <textarea
          aria-label={t.memo}
          placeholder={t.memo}
          readonly={!props.endpoint}
          onClick={requireLogin}
          onKeyDown={(event: KeyboardEvent) => {
            // Tab and the like pass through; only typing asks to sign in.
            if (
              event.key.length === 1 ||
              event.key === 'Enter' ||
              event.key === 'Backspace'
            )
              requireLogin(event)
          }}
          onInput={(event: Event) => {
            if (!requireLogin(event)) edit(memo().value, color())
          }}
          onBlur={() => void flush()}
        />
        <div
          className="sticky-colors"
          role="radiogroup"
          aria-label={notes.palette}
        >
          {STICKY_COLORS.map((choice) => (
            <label key={choice} onPointerDown={requireLogin}>
              <input
                type="radio"
                name="end-color"
                value={choice}
                aria-label={notes.colors[choice]}
                checked={color() === choice}
                onClick={(event: MouseEvent) => {
                  if (!requireLogin(event)) edit(memo().value, choice)
                }}
                onKeyDown={(event: KeyboardEvent) => {
                  if (
                    [
                      ' ',
                      'Enter',
                      'ArrowLeft',
                      'ArrowRight',
                      'ArrowUp',
                      'ArrowDown',
                    ].includes(event.key)
                  )
                    requireLogin(event)
                }}
              />
            </label>
          ))}
        </div>
        <span role="status">{saved() ? t.saved : ''}</span>
        <span role="alert">{error()}</span>
      </div>
      <button
        className="end-close"
        type="button"
        aria-label={notes.close}
        onClick={close}
      >
        ×
      </button>
    </div>
  )
}
