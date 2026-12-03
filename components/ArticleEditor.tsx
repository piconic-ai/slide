'use client'

import {
  createSignal,
  createMutation,
  http,
  onMount,
  onCleanup,
} from '@barefootjs/client'
import type { Child } from '../types'
import type { ArticleState } from '../src/articles/article'
import type { Lang } from '../src/site/i18n'
import { editorText } from '../src/articles/editor-text'
import { editorSave } from '../src/articles/editor-save-client'

interface ArticleEditorProps {
  lang: Lang
  slug: string
  state: ArticleState
  unsaved: boolean
  stale: boolean
  children?: Child
}

export function ArticleEditor(props: ArticleEditorProps) {
  const t = editorText[props.lang]
  const action = '/my/slides/' + props.slug + '/article'
  const [pending, setPending] = createSignal(props.state === 'pending')
  const [status, setStatus] = createSignal('')
  let root: HTMLElement
  let revision: HTMLInputElement
  let box: HTMLTextAreaElement
  let pane: HTMLElement
  let wide: MediaQueryList
  let previewRequest: AbortController | undefined
  let previewTimer: ReturnType<typeof setTimeout> | undefined
  const [, write] = createMutation(() =>
    http.post<unknown>(
      action + '/autosave',
      new URLSearchParams({ body: box.value, revision: revision.value }),
      { credentials: 'same-origin' },
    ),
  )
  const saves = editorSave({
    lang: props.lang,
    initial: () => (props.unsaved ? null : box.defaultValue),
    stale: props.stale,
    body: () => box.value,
    write,
    say: setStatus,
    accept(result) {
      revision.value = String(result.revision)
      setPending(result.pending)
    },
  })
  const cancelPreview = () => {
    clearTimeout(previewTimer)
    previewRequest?.abort()
    previewRequest = undefined
  }
  const render = async () => {
    const request = new AbortController()
    previewRequest = request
    try {
      // Each draft is private and transient. Keep only the current request.
      const response = await fetch(action + '/render', {
        method: 'POST',
        body: new URLSearchParams({ body: box.value }),
        signal: request.signal,
      })
      if (!response.ok) return
      const markup = await response.text()
      if (!request.signal.aborted && wide.matches) pane.innerHTML = markup
    } catch {
      /* Preserve the previous preview on cancellation or a transient error. */
    } finally {
      if (previewRequest === request) previewRequest = undefined
    }
  }
  const changed = () => {
    saves.changed()
    cancelPreview()
    if (wide.matches) previewTimer = setTimeout(render, 400)
  }
  const resized = () => {
    cancelPreview()
    if (wide.matches) void render()
  }
  onMount(() => {
    box = root.querySelector('textarea[name=body]')!
    revision = root.querySelector('input[name=revision]')!
    pane = root.querySelector('[data-article-pane]')!
    wide = matchMedia('(min-width: 1100px)')
    saves.start()
    wide.addEventListener('change', resized)
    addEventListener('beforeunload', saves.warn)
    if (box.value !== box.defaultValue) changed()
  })
  onCleanup(() => {
    cancelPreview()
    wide?.removeEventListener('change', resized)
    removeEventListener('beforeunload', saves.warn)
    saves.dispose()
  })
  return (
    <div className="article-editor-controls">
      <div className="article-toolbar">
        <span className="article-state" data-state-chips="">
          {props.state !== 'none' && (
            <span
              className={
                props.state === 'draft'
                  ? 'status-chip status-draft'
                  : 'status-chip status-public'
              }
            >
              {props.state === 'draft' ? t.draft : t.published}
            </span>
          )}
          {props.state !== 'none' && (
            <span
              className="status-chip status-paused"
              data-pending-chip=""
              hidden={!pending()}
            >
              {t.pending}
            </span>
          )}
        </span>
        <span className="article-saved" data-autosave-status="" role="status">
          {status()}
        </span>
        <a className="article-guide" href="/help/articles/markdown">
          {t.guide}
        </a>
      </div>
      <div
        className="article-split"
        ref={(el: HTMLElement) => {
          root = el
        }}
        onInput={changed}
        onSubmit={(e: SubmitEvent) => saves.submit(e)}
        onClick={(e: MouseEvent) => {
          if (
            e.target instanceof Element &&
            e.target.closest('[data-article-pane] a')
          )
            e.preventDefault()
        }}
      >
        {props.children}
      </div>
    </div>
  )
}
