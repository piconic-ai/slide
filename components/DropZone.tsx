'use client'

import { Button } from './ui/button'
import { Progress } from './ui/progress'
import { createMemo, createSignal, onCleanup } from '@barefootjs/client'
import { ExternalSlideForm } from './ExternalSlideForm'
import { frameMarkTarget } from '../src/help/frame-places'
import { DROP_ACCEPT } from '../src/drops/accept'
import { mark, stash } from '../src/drops/browser-client'
import { receiveDrops, type DropView } from '../src/drops/receiver-client'
import { resumeSource } from '../src/external-slides/pending-client'
import { stashSignInPath, type StashPlace } from '../src/drops/stash'
import { dropText, formatBytes } from '../src/drops/text'
import type { Lang } from '../src/site/i18n'
import { UPLOAD_MARK } from '../src/site/upload-mark'

interface DropZoneProps {
  lang: Lang
  /**
   * Where the frame stands: on the page to upload, on the top page, over the
   * list of slides, or on the page of one slide, before and after its first
   * version.
   */
  placement: 'upload' | 'home' | 'list' | 'first' | 'replace'
  title: string
  /** Said under the button in place of the kinds and sizes it takes. */
  note?: string
  slug?: string
}

const marker = (present: boolean) => (present ? '' : undefined)

function zoneClass(placement: DropZoneProps['placement'], member: boolean) {
  const classes = {
    upload: 'drop-zone drop-zone-large',
    home: member ? 'drop-zone' : 'drop-zone drop-zone-large',
    list: 'drop-zone',
    first: 'drop-zone drop-zone-first',
    replace: 'drop-zone drop-zone-low',
  }
  return classes[placement]
}

/** The page a guest comes back to; the other frames are for members only. */
const returnOf = (placement: DropZoneProps['placement']): StashPlace | null =>
  placement === 'upload' ? 'upload' : placement === 'home' ? 'top' : null

/** A new slide, or a new version of the slide this frame belongs to. */
const targetOf = (slug: string | undefined) =>
  slug ? { kind: 'version' as const, slug } : { kind: 'new' as const }

/**
 * Once sign-in is known: a member continues the URL they pasted before
 * signing in; for a guest, the top page shows its parts for guests.
 */
function membershipKnown(zone: HTMLElement, signed: boolean) {
  if (signed) resumeSource(zone)
  else zone.closest('.home')?.setAttribute('data-member', 'no')
}

/** The label, live announcement, and next action belong to this frame's current file. */
export function DropZone(props: DropZoneProps) {
  const help = frameMarkTarget('drop-source', props.lang)
  const words = dropText(props.lang)
  const target = targetOf(props.slug)
  const place = returnOf(props.placement)
  const [view, setView] = createSignal<DropView>({ kind: 'idle' })
  const [mounted, setMounted] = createSignal(false)
  const [ready, setReady] = createSignal(false)
  const [over, setOver] = createSignal(false)
  const [member, setMember] = createSignal(false)
  const idle = createMemo(() => view().kind === 'idle')
  /** The title only asks to drag a file here, which a finger cannot. */
  const byMouse = createMemo(
    () => props.placement === 'upload' && idle() && !over(),
  )
  const fileLabel = createMemo(() => {
    const state = view()
    return state.kind === 'idle'
      ? ''
      : words.pickedFile(state.file.name, formatBytes(state.file.size))
  })
  const picked = createMemo(
    () => view().kind === 'picked' || view().kind === 'retry',
  )
  const refusal = createMemo(() => {
    const state = view()
    return state.kind === 'idle' || state.kind === 'retry'
      ? state.refusal
      : undefined
  })
  const progress = createMemo(() => {
    const state = view()
    return state.kind === 'receiving' ? state.progress : undefined
  })
  const signInHref = createMemo(() => {
    const state = view()
    return state.kind === 'picked' && place
      ? stashSignInPath(place, state.token)
      : undefined
  })
  const title = createMemo(() => {
    if (over()) return words.release
    switch (view().kind) {
      case 'idle':
        return props.title
      case 'receiving':
        return words.receiving
      case 'retry':
        return words.notReceived
      case 'picked':
        return words.picked
    }
  })
  const note = createMemo(() => {
    const state = view()
    switch (state.kind) {
      case 'idle':
        return props.note ?? words.limits
      case 'receiving':
        return fileLabel()
      case 'retry':
        return words.notReceivedNote
      case 'picked':
        return words.pickedNote
    }
  })
  let zone: HTMLElement | undefined
  let controller: AbortController | undefined
  let receiver: ReturnType<typeof receiveDrops>
  const focus = (selector: string) =>
    zone?.querySelector<HTMLElement>(selector)?.focus()
  const change = (next: DropView) => {
    const focused = zone?.contains(document.activeElement)
    setView(next)
    if (!focused) return
    const selector = {
      idle: '[data-drop-choose]',
      receiving: '[data-drop-title]',
      picked: '[data-drop-sign-in]',
      retry: '[data-drop-retry]',
    }[next.kind]
    queueMicrotask(() => {
      if (zone?.isConnected && view() === next) focus(selector)
    })
  }
  const start = async (refresh = false) => {
    controller?.abort()
    const current = new AbortController()
    controller = current
    setReady(false)
    setOver(false)
    setMember(false)
    setView({ kind: 'idle' })
    receiver = receiveDrops(
      props.lang,
      target,
      place !== null,
      current.signal,
      change,
      refresh,
    )
    setMounted(true)
    await receiver.restore((signed) => {
      setMember(signed)
      if (zone) membershipKnown(zone, signed)
    })
    if (!current.signal.aborted) setReady(true)
  }
  const leave = () => controller?.abort()
  const restored = (event: PageTransitionEvent) => {
    if (event.persisted) void start(true)
  }
  const mount = (element: HTMLElement) => {
    zone = element
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', restored)
    void start()
  }
  onCleanup(() => {
    leave()
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('pageshow', restored)
  })
  const dragging = (event: DragEvent) => {
    event.preventDefault()
    if (view().kind !== 'receiving') setOver(true)
  }
  // While a file is over the frame, the parts in it let the pointer through
  // (page-style.ts), so only the frame itself is left. Which element is entered
  // instead is not asked: Safari does not say.
  const left = (event: DragEvent) => {
    if (event.target === event.currentTarget) setOver(false)
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    setOver(false)
    if (mounted())
      void receiver.files(Array.from(event.dataTransfer?.files ?? []))
  }
  const choose = () =>
    zone?.querySelector<HTMLInputElement>('[data-drop-input]')?.click()
  const select = (event: Event) => {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (ready()) void receiver.files(files)
  }
  const again = () => {
    const state = view()
    if (state.kind === 'retry') void receiver.send(state.file, state.attempt)
  }
  const another = async () => {
    const current = controller
    const previous = view()
    await stash.clear()
    if (current?.signal.aborted || view() !== previous) return
    change({ kind: 'idle' })
  }
  const remember = () => {
    const state = view()
    if (state.kind === 'picked') mark.leave(state.attempt, state.token)
  }
  return (
    <section
      ref={mount}
      className={zoneClass(props.placement, member())}
      data-drop-zone={props.slug ? 'replace' : 'new'}
      data-deck={props.slug}
      data-drop-stash={marker(place !== null)}
      data-mounted={marker(mounted())}
      data-busy={marker(view().kind === 'receiving')}
      data-picked={marker(picked())}
      data-over={marker(over())}
    >
      <div
        className="drop-frame"
        onDragEnter={dragging}
        onDragOver={dragging}
        onDragLeave={left}
        onDrop={drop}
      >
        {!props.slug && props.placement !== 'upload' && (
          <a
            className="help-mark"
            href={help.href}
            aria-label={help.label}
            title={help.label}
          >
            <span aria-hidden="true">?</span>
          </a>
        )}
        <svg className="drop-mark" viewBox="0 0 28 28" aria-hidden="true">
          <path d={UPLOAD_MARK} />
        </svg>
        <p
          className="drop-refusal"
          role={refusal() ? 'alert' : undefined}
          data-refusal={marker(!!refusal())}
          hidden={!refusal()}
        >
          {refusal()?.message ?? ''}
          {refusal()?.help && (
            <>
              {' '}
              <a className="help-link" href={refusal()?.help?.href}>
                {refusal()?.help?.label}
              </a>
            </>
          )}
        </p>
        {props.placement === 'home' ? (
          <h1 className="drop-title" data-drop-title="" tabindex={-1}>
            {title()}
          </h1>
        ) : (
          <p
            className="drop-title"
            data-drop-title=""
            data-by-mouse={marker(byMouse())}
            tabindex={-1}
          >
            {title()}
          </p>
        )}
        <p className="drop-or" hidden={!idle()}>
          {words.or}
        </p>
        <Button
          type="button"
          variant={props.slug ? 'outline' : 'default'}
          data-drop-choose=""
          disabled={!ready()}
          hidden={!idle()}
          onClick={choose}
        >
          {words.choose}
        </Button>
        <input
          type="file"
          data-drop-input=""
          accept={DROP_ACCEPT}
          aria-label={words.choose}
          hidden
          onChange={select}
        />
        <div className="drop-picked" hidden={!picked()}>
          <p className="drop-file">{fileLabel()}</p>
          <a
            className="button-primary"
            data-drop-sign-in=""
            href={signInHref()}
            hidden={view().kind !== 'picked'}
            onClick={remember}
          >
            {words.signInToContinue}
          </a>
          <Button
            type="button"
            data-drop-retry=""
            hidden={view().kind !== 'retry'}
            onClick={again}
          >
            {words.sendAgain}
          </Button>
          <Button type="button" variant="outline" onClick={another}>
            {words.pickAnother}
          </Button>
        </div>
        <p className="drop-note" data-drop-note="">
          {note()}
        </p>
        <Progress
          value={progress()?.received ?? 0}
          max={progress()?.total}
          aria-valuetext={
            progress()
              ? words.progress(progress()!.received, progress()!.total)
              : undefined
          }
          hidden={!progress()}
        />
        <p
          className="drop-status"
          role={progress() ? 'status' : undefined}
          hidden={!progress()}
        >
          {progress() ? words.receivingNote : ''}
        </p>
      </div>
      {!props.slug && (
        <ExternalSlideForm
          lang={props.lang}
          signIn={member() ? null : place}
          ready={ready() && idle()}
        />
      )}
    </section>
  )
}
