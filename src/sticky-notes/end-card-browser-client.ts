import { requestSettled } from './sticky-settle'
import { connectRelationship } from '../share/viewer-relationship-client'
import {
  createEndCardController,
  type EndCardView,
} from './end-card-controller'
import { loadCardMemo, writeCardMemo } from './end-card-client'
import { noteLength, type StickyColor } from './note-rules'

export function bindEndCard(
  props: { url: string; endpoint: string | null; handle: string },
  root: () => HTMLElement | undefined,
  view: EndCardView,
  setFollowing: (value: boolean) => void,
  setLength: (value: number) => void,
) {
  let viewer: HTMLElement | null = null
  let relation: ReturnType<typeof connectRelationship>
  const memo = () => root()?.querySelector('textarea')!
  const controller = createEndCardController<number>({
    ...view,
    url: props.url,
    endpoint: props.endpoint,
    write: writeCardMemo,
    load: loadCardMemo,
    schedule: (callback, delay) => window.setTimeout(callback, delay),
    cancel: (timer) => window.clearTimeout(timer),
    href: () => location.href,
    replace: (address) => history.replaceState(history.state, '', address),
    assign: (path) => location.assign(path),
    page: () => viewer?.dataset ?? {},
    promptLogin: () =>
      root()
        ?.querySelector<HTMLAnchorElement>('[data-login-prompt="card"]')
        ?.click(),
    notifySaved: () =>
      root()?.dispatchEvent(
        new CustomEvent('sticky-note-saved', { bubbles: true }),
      ),
    markOpen(value) {
      viewer?.toggleAttribute('data-end-card-open', value)
      viewer?.dispatchEvent(new Event('viewer-end-card-changed'))
    },
    setMemo: (value) => {
      memo().value = value
      setLength(noteLength(value))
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
    dialogOpen: () =>
      document.querySelector('dialog[open], .slide-page[data-writing]') != null,
    listen(refresh, escape, path) {
      viewer = root()?.closest<HTMLElement>('.viewer') ?? null
      const link = root()?.querySelector<HTMLAnchorElement>('.end-follow a')
      if (link && props.endpoint)
        relation = connectRelationship(
          link,
          { state: 'can-follow', slide: path, pending: null },
          (value) => setFollowing(value.state !== 'can-follow'),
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
    follow: (event: MouseEvent) =>
      relation?.activate(event, 'follow', props.handle),
    input(event: Event, color: StickyColor) {
      setLength(noteLength(memo().value))
      if (!requireLogin(event)) controller.edit(memo().value, color)
    },
    memoKey(event: KeyboardEvent) {
      if (
        event.key.length === 1 ||
        event.key === 'Enter' ||
        event.key === 'Backspace'
      )
        requireLogin(event)
    },
    colorKey(event: KeyboardEvent) {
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
    },
  }
}
