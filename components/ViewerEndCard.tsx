'use client'

import { routeOf } from '@/zero/shared'
import { FaceImage } from './FaceImage'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { endCardCopyText } from '../src/sticky-notes/copy-text'
import type { Lang } from '../src/site/i18n'
import { postPrefixes, postUrl } from '../src/share/share-links'
import { viewerShareText } from '../src/share/viewer-share-text'
import { createBackdropPress } from '../src/sticky-notes/viewer-note-controller'
import { bindEndCard } from '../src/sticky-notes/end-card-browser-client'
import { cardText } from '../src/sticky-notes/end-card-text'
import { stickyText } from '../src/sticky-notes/viewer-text'
import type { StickyColor } from '../src/sticky-notes/note-rules'
import { setNoteMenuLift } from '../src/sticky-notes/note-menu-dom'
import { pendingDeletes } from '../src/sticky-notes/undo-store'
import { deleteStickyNote } from '../src/sticky-notes/delete-client'
import { NoteCard } from './NoteCard'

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
  const [ready, setReady] = createSignal(false)
  const [open, setOpen] = createSignal(false)
  const [color, setColor] = createSignal<StickyColor>('yellow')
  const [url, setUrl] = createSignal(props.url)
  const [slide, setSlide] = createSignal(props.slide)
  const [following, setFollowing] = createSignal(false)
  const [error, setError] = createSignal('')
  const [saved, setSaved] = createSignal(false)
  const [length, setLength] = createSignal(0)
  const [hasNote, setHasNote] = createSignal(false)
  let root: HTMLElement | undefined
  const card = bindEndCard(
    { url: props.url, endpoint: props.endpoint, handle: props.handle },
    () => root,
    {
      deletes: () => pendingDeletes(deleteStickyNote),
      open,
      setOpen,
      setReady,
      setHasNote,
      setColor,
      setUrl,
      setSlide,
      setSaved,
      setError: (key) => setError(key ? notes[key] : ''),
    },
    setFollowing,
    setLength,
  )
  function copyText() {
    return endCardCopyText(
      props,
      root!.querySelector('textarea')!.value,
      card.notePage(),
      url(),
    )
  }
  const backdrop = createBackdropPress(
    (event: MouseEvent) => event.target === root,
    card.close,
  )
  onMount(() => card.mount())
  onCleanup(() => card.cleanup())
  return (
    <div
      className="end-card"
      role="dialog"
      aria-labelledby="end-card-name"
      onPointerDown={backdrop.down}
      onPointerUp={backdrop.up}
      onClick={backdrop.click}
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
              {props.avatar && <FaceImage src={props.avatar} />}
            </span>
            <a
              href={routeOf('GET /follows/new', {
                query: { handle: props.handle, slide: slide() },
              })}
              aria-label={t.followName(props.handle)}
              data-login-prompt={props.endpoint ? undefined : 'follow'}
              onClick={(event: MouseEvent) => card.follow(event)}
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
      <NoteCard
        editor={{ mode: 'editing' }}
        onDelete={card.remove}
        onMenuLift={(px: number) => setNoteMenuLift(root, px)}
        className="end-note"
        name="end-color"
        color={color()}
        disabled={Boolean(props.endpoint) && !ready()}
        readonly={!props.endpoint}
        memoLabel={t.memo}
        placeholder={t.memo}
        hasNote={hasNote()}
        menuLabels={notes}
        copyText={copyText}
        palette={notes.palette}
        colorNames={notes.colors}
        memoLength={length()}
        status={saved() ? t.saved : ''}
        error={error()}
        closeLabel={notes.close}
        closeClass="end-close"
        onMemoInput={(event: Event) => card.input(event, color())}
        onMemoBlur={card.flush}
        onMemoClick={card.requireLogin}
        onMemoKeyDown={card.memoKey}
        onColor={card.input}
        onColorPress={card.requireLogin}
        onColorKeyDown={card.colorKey}
        onClose={card.close}
      />
      {!props.endpoint && (
        <a
          hidden
          data-login-prompt="card"
          data-slide={slide()}
          href={routeOf('GET /login', {
            query: { to: slide() + '?sticky=card' },
          })}
        />
      )}
    </div>
  )
}
