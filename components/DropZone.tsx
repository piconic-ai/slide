'use client'

import { createMemo, createSignal, onCleanup } from '@barefootjs/client'
import { ExternalSlideForm } from './ExternalSlideForm'
import { frameMarkTarget } from '../src/help/frame-places'
import { DROP_ACCEPT } from '../src/drops/accept'
import { mark, stash } from '../src/drops/browser-client'
import { receiveDrops, type DropView } from '../src/drops/receiver-client'
import { resumeSource } from '../src/external-slides/pending-client'
import { stashSignInPath } from '../src/drops/stash'
import { dropText, formatBytes } from '../src/drops/text'
import type { Lang } from '../src/site/i18n'

interface DropZoneProps {
  lang: Lang
  placement: 'home' | 'list' | 'first' | 'replace'
  title: string
  note?: string
  slug?: string
}

const marker = (present: boolean) => (present ? '' : undefined)

function zoneClass(placement: DropZoneProps['placement'], member: boolean) {
  const classes = {
    home: member ? 'drop-zone' : 'drop-zone drop-zone-large',
    list: 'drop-zone',
    first: 'drop-zone drop-zone-first',
    replace: 'drop-zone drop-zone-low',
  }
  return classes[placement]
}

const chooseLabelOf = (lang: Lang) =>
  lang === 'en'
    ? 'Choose slides (HTML or ZIP)'
    : 'HTML スライドを選ぶ（HTML・ZIP）'

/** A new slide, or a new version of the slide this frame belongs to. */
const targetOf = (slug: string | undefined) =>
  slug ? { kind: 'version' as const, slug } : { kind: 'new' as const }

/** A guest on the top page signs in before a pasted URL is registered. */
const isGuestAtHome = (
  placement: DropZoneProps['placement'],
  member: boolean,
) => placement === 'home' && !member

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
  const chooseLabel = chooseLabelOf(props.lang)
  const target = targetOf(props.slug)
  const [view, setView] = createSignal<DropView>({ kind: 'idle' })
  const [mounted, setMounted] = createSignal(false)
  const [ready, setReady] = createSignal(false)
  const [over, setOver] = createSignal(false)
  const [member, setMember] = createSignal(false)
  const visibleFile = createMemo(() => {
    const state = view()
    return state.kind === 'idle' ? null : state.file
  })
  const fileLabel = createMemo(() => {
    const file = visibleFile()
    return file ? words.pickedFile(file.name, formatBytes(file.size)) : ''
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
        return props.note
      case 'receiving':
        return state.file.name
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
      props.placement === 'home',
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
      data-drop-stash={marker(props.placement === 'home')}
      data-busy={marker(view().kind === 'receiving')}
      data-picked={marker(picked())}
      data-over={marker(over())}
      onDragEnter={dragging}
      onDragOver={dragging}
      onDragLeave={(event: DragEvent) => {
        if (!zone?.contains(event.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={drop}
    >
      {!props.slug && (
        <a
          className="help-mark"
          href={help.href}
          aria-label={help.label}
          title={help.label}
        >
          <span aria-hidden="true">?</span>
        </a>
      )}
      {props.placement === 'home' ? (
        <h1 className="drop-title" data-drop-title="" tabindex={-1}>
          {title()}
        </h1>
      ) : (
        <p className="drop-title" data-drop-title="" tabindex={-1}>
          {title()}
        </p>
      )}
      <button
        type="button"
        className="button-secondary"
        data-drop-choose=""
        disabled={!ready()}
        hidden={view().kind !== 'idle'}
        onClick={choose}
      >
        {chooseLabel}
      </button>
      <input
        type="file"
        data-drop-input=""
        accept={DROP_ACCEPT}
        aria-label={chooseLabel}
        hidden
        onChange={select}
      />
      {!props.slug && (
        <ExternalSlideForm
          lang={props.lang}
          guest={isGuestAtHome(props.placement, member())}
          ready={ready()}
          hidden={view().kind !== 'idle'}
        />
      )}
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
        <button
          type="button"
          className="button-primary"
          data-drop-retry=""
          hidden={view().kind !== 'retry'}
          onClick={again}
        >
          {words.sendAgain}
        </button>
        <button type="button" className="button-secondary" onClick={another}>
          {words.pickAnother}
        </button>
      </div>
      <p className="drop-note" data-drop-note="" hidden={!note()}>
        {note()}
      </p>
      <div
        className="drop-progress"
        role={mounted() ? 'progressbar' : undefined}
        aria-valuemin="0"
        aria-valuemax={progress()?.total}
        aria-valuenow={progress()?.received}
        aria-valuetext={
          progress()
            ? words.progress(progress()!.received, progress()!.total)
            : undefined
        }
        hidden={!progress()}
      >
        <span
          style={{
            width:
              (progress()
                ? (100 * progress()!.received) / progress()!.total
                : 0) + '%',
          }}
        />
      </div>
      <p
        className="drop-status"
        role={refusal() ? 'alert' : progress() ? 'status' : undefined}
        data-refusal={marker(!!refusal())}
        hidden={!refusal() && !progress()}
      >
        {refusal()?.message ?? (progress() ? words.receivingNote : '')}
        {refusal()?.help && (
          <>
            {' '}
            <a className="help-link" href={refusal()?.help?.href}>
              {refusal()?.help?.label}
            </a>
          </>
        )}
      </p>
    </section>
  )
}
