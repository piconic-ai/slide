import { connectRelationship } from '../share/viewer-relationship-client'
import { createCardMemo, type CardSaid } from './card-memo-controller'
import {
  createEndCardController,
  type EndCardView,
} from './end-card-controller'
import { noteLength } from './note-rules'
import { keepNote, noteNow, noteThere, tellGone } from './note-sheet-client'
import { requestSettled } from './sticky-settle'
import type { pendingDeletes } from './undo-store'

/** The card of the last page, on the page that it is part of. */
export function bindEndCard(
  props: { url: string; endpoint: string | null; handle: string },
  root: () => HTMLElement | undefined,
  deletes: () => ReturnType<typeof pendingDeletes>,
  view: EndCardView & {
    setFollowing(value: boolean): void
    setLength(value: number): void
    setSaid(what: CardSaid | null): void
  },
) {
  let viewer: HTMLElement | null = null
  let relation: ReturnType<typeof connectRelationship>
  const field = () => root()!.querySelector('textarea')!
  const timers = {
    schedule: (run: () => void, delay: number) => window.setTimeout(run, delay),
    cancel: (timer: number | undefined) => window.clearTimeout(timer),
  }
  const memo = createCardMemo<number>({
    ...timers,
    memo: {
      get: () => field().value,
      set(text) {
        field().value = text
        view.setLength(noteLength(text))
      },
    },
    there: (page) => noteThere(viewer, page),
    now: (id) => noteNow(viewer, id),
    save: (sheet, text) =>
      keepNote({ endpoint: props.endpoint! }, deletes(), sheet, text),
    async remove({ id, page }) {
      deletes().remove({ id, page })
      return (await deletes().commitNow(id)) !== 'failed'
    },
    saved: (note) =>
      viewer?.dispatchEvent(
        new CustomEvent('sticky-note-saved', { detail: { note } }),
      ),
    gone: (id) => tellGone(viewer, id),
    left: (detail) =>
      viewer?.dispatchEvent(new CustomEvent('sticky-note-left', { detail })),
    login: (sheet, text) =>
      viewer?.dispatchEvent(
        new CustomEvent('sticky-note-login', { detail: { sheet, text } }),
      ),
    say: view.setSaid,
  })
  const controller = createEndCardController<number>({
    ...view,
    ...timers,
    memo,
    url: props.url,
    isSignedIn: props.endpoint !== null,
    href: () => location.href,
    replace: (address) => history.replaceState(history.state, '', address),
    page: () => viewer?.dataset ?? {},
    promptLogin: () =>
      root()
        ?.querySelector<HTMLAnchorElement>('[data-login-prompt="card"]')
        ?.click(),
    markOpen(value) {
      viewer?.toggleAttribute('data-end-card-open', value)
      viewer?.dispatchEvent(new Event('viewer-end-card-changed'))
    },
    captureFocus: () => {
      const previous = document.activeElement
      return () => {
        if (previous instanceof HTMLElement && previous.isConnected)
          previous.focus()
      }
    },
    focusCard: () => queueMicrotask(() => root()?.focus()),
    fullscreen: () =>
      document.fullscreenElement != null ||
      document.documentElement.classList.contains('reading-fullscreen') ||
      viewer?.querySelector('[data-pseudo-fullscreen]') != null,
    settled: () => (viewer ? requestSettled(viewer) : Promise.resolve()),
    dialogOpen: () => document.querySelector('dialog[open]') != null,
    isSheetOut: () =>
      document.querySelector('.slide-page[data-writing]') != null,
    isOffered: () => document.querySelector('.of-draft:not([hidden])') != null,
    listen(refresh, escape, path) {
      viewer = root()?.closest<HTMLElement>('.viewer') ?? null
      const follow = () => memo.follow(deletes().isRemoved)
      if (props.endpoint)
        viewer?.addEventListener('viewer-notes-changed', follow)
      const link = root()?.querySelector<HTMLAnchorElement>('.end-follow a')
      if (link && props.endpoint)
        relation = connectRelationship(
          link,
          { state: 'can-follow', slide: path, pending: null },
          (value) => view.setFollowing(value.state !== 'can-follow'),
        )
      viewer?.addEventListener('viewer-page-changed', refresh)
      viewer?.addEventListener('viewer-writing-changed', refresh)
      document.addEventListener('keydown', escape)
      document.addEventListener('fullscreenchange', refresh)
      // A dialog's close does not bubble; capture it to arm a deferred card.
      document.addEventListener('close', refresh, true)
      const watch = new MutationObserver(refresh)
      watch.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      })
      if (viewer)
        watch.observe(viewer, {
          subtree: true,
          attributes: true,
          attributeFilter: ['data-pseudo-fullscreen'],
        })
      return () => {
        viewer?.removeEventListener('viewer-notes-changed', follow)
        viewer?.removeEventListener('viewer-page-changed', refresh)
        viewer?.removeEventListener('viewer-writing-changed', refresh)
        document.removeEventListener('keydown', escape)
        document.removeEventListener('fullscreenchange', refresh)
        document.removeEventListener('close', refresh, true)
        watch.disconnect()
        relation?.dispose()
      }
    },
  })
  const { requireLogin } = controller
  return {
    ...controller,
    /** What is written is kept now, and not after a pause. */
    keep: () => void (props.endpoint && memo.keep()),
    follow: (event: MouseEvent) =>
      relation?.activate(event, 'follow', props.handle),
    written(event: Event) {
      view.setLength(noteLength(field().value))
      if (!requireLogin(event)) memo.written()
    },
    /** A guest who begins to write is told to sign in. */
    memoKey(event: KeyboardEvent) {
      if (
        event.key.length === 1 ||
        event.key === 'Enter' ||
        event.key === 'Backspace'
      )
        requireLogin(event)
    },
  }
}
