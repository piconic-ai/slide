'use client'

import { Button } from './ui/button'
import { Progress } from './ui/progress'
import { createMemo, createSignal, onCleanup } from '@barefootjs/client'
import { ExternalSlideForm } from './ExternalSlideForm'
import { frameMarkTarget } from '../src/help/frame-places'
import { DROP_ACCEPT } from '../src/drops/accept'
import { dragDepth } from '../src/drops/drag-depth'
import { mark, stash } from '../src/drops/browser-client'
import { receiveDrops, type DropView } from '../src/drops/receiver-client'
import { LEAVE_EVENT } from '../src/drops/leave-event'
import { resumeSource } from '../src/external-slides/pending-client'
import { stashSignInPath } from '../src/drops/stash'
import { dropText, formatBytes } from '../src/drops/text'
import type { Lang } from '../src/site/i18n'
import { UPLOAD_MARK } from '../src/site/upload-mark'

interface DropZoneProps {
  lang: Lang
  /**
   * Where the frame stands: on the page to upload, over the list of slides, or
   * on the page of one slide, before and after its first version.
   */
  placement: 'upload' | 'list' | 'first' | 'replace'
  title: string
  /** Said under the button in place of the kinds and sizes it takes. */
  note?: string
  slug?: string
}

const marker = (present: boolean) => (present ? '' : undefined)

const CLASSES = {
  upload: 'drop-zone drop-zone-large',
  list: 'drop-zone drop-zone-row',
  first: 'drop-zone drop-zone-first',
  replace: 'drop-zone drop-zone-low',
}

/** A new slide, or a new version of the slide this frame belongs to. */
const targetOf = (slug: string | undefined) =>
  slug ? { kind: 'version' as const, slug } : { kind: 'new' as const }

/** The label, live announcement, and next action belong to this frame's current file. */
export function DropZone(props: DropZoneProps) {
  const help = frameMarkTarget('drop-source', props.lang)
  const words = dropText(props.lang)
  const target = targetOf(props.slug)
  // Guests come here too; the other frames are for members only.
  const keeps = props.placement === 'upload'
  const [view, setView] = createSignal<DropView>({ kind: 'idle' })
  const [mounted, setMounted] = createSignal(false)
  const [ready, setReady] = createSignal(false)
  const [over, setOver] = createSignal(false)
  const [member, setMember] = createSignal(false)
  const idle = createMemo(() => view().kind === 'idle')
  /** The title only asks to drag a file here, which a finger cannot. */
  const byMouse = createMemo(() => props.placement === 'upload' && idle())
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
    return state.kind === 'picked' ? stashSignInPath(state.token) : undefined
  })
  const title = createMemo(() => {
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
  const drag = dragDepth(setOver)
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
  /** Whether nothing on this page would be lost by leaving it. */
  const mayLeave = (later?: () => void) =>
    zone?.dispatchEvent(
      new CustomEvent(LEAVE_EVENT, {
        bubbles: true,
        cancelable: true,
        detail: later,
      }),
    ) === true
  const goTo = (path: string) => {
    if (mayLeave(() => goTo(path))) location.assign(path)
  }
  const start = async (refresh = false) => {
    controller?.abort()
    const current = new AbortController()
    controller = current
    setReady(false)
    drag.end()
    setMember(false)
    setView({ kind: 'idle' })
    receiver = receiveDrops(
      props.lang,
      target,
      keeps,
      current.signal,
      change,
      goTo,
      refresh,
    )
    setMounted(true)
    await receiver.restore((signed) => {
      setMember(signed)
      // They go on with the URL they pasted before signing in.
      if (signed && zone) resumeSource(zone)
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
    // The mouse is not heard while something is dragged: however the drag
    // ended, and whether or not the frame was told, it is over.
    window.addEventListener('mousemove', drag.end, { passive: true })
    void start()
  }
  onCleanup(() => {
    leave()
    window.removeEventListener('pagehide', leave)
    window.removeEventListener('pageshow', restored)
    window.removeEventListener('mousemove', drag.end)
  })
  const entered = (event: DragEvent) => {
    event.preventDefault()
    if (view().kind !== 'receiving') drag.enter()
  }
  const drop = (event: DragEvent) => {
    event.preventDefault()
    drag.end()
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (mounted() && mayLeave()) void receiver.files(files)
  }
  const choose = () =>
    zone?.querySelector<HTMLInputElement>('[data-drop-input]')?.click()
  const select = (event: Event) => {
    const input = event.target as HTMLInputElement
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (ready() && mayLeave()) void receiver.files(files)
  }
  const again = () => {
    const state = view()
    if (state.kind === 'retry' && mayLeave())
      void receiver.send(state.file, state.attempt)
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
      className={CLASSES[props.placement]}
      data-drop-zone={props.slug ? 'replace' : 'new'}
      data-deck={props.slug}
      data-drop-stash={marker(keeps)}
      data-mounted={marker(mounted())}
      data-busy={marker(view().kind === 'receiving')}
      data-picked={marker(picked())}
      data-over={marker(over())}
    >
      <div
        className="drop-frame"
        onDragEnter={entered}
        onDragOver={(event: DragEvent) => event.preventDefault()}
        onDragLeave={drag.leave}
        onDrop={drop}
      >
        {props.placement === 'list' && (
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
        <p
          className="drop-title"
          data-drop-title=""
          data-by-mouse={marker(byMouse())}
          tabindex={-1}
        >
          {title()}
        </p>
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
        <div className="drop-over" hidden={!over()}>
          <svg className="drop-mark" viewBox="0 0 28 28" aria-hidden="true">
            <path d={UPLOAD_MARK} />
          </svg>
          <p className="drop-title">{words.release}</p>
        </div>
      </div>
      {!props.slug && (
        <ExternalSlideForm
          lang={props.lang}
          guest={keeps && !member()}
          ready={ready() && idle()}
        />
      )}
    </section>
  )
}
