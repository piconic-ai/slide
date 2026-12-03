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
import {
  articleEditorSession,
  articleSaveFields,
  editorControls,
} from '../src/articles/editor-session-client'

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
  let fields: ReturnType<typeof editorControls>
  let session: ReturnType<typeof articleEditorSession> | undefined
  const [, write] = createMutation(() =>
    http.post<unknown>(action + '/autosave', articleSaveFields(fields), {
      credentials: 'same-origin',
    }),
  )
  onMount(() => {
    fields = editorControls(root)
    session = articleEditorSession(fields, action, {
      lang: props.lang,
      unsaved: props.unsaved,
      stale: props.stale,
      say: setStatus,
      pending: setPending,
      write,
    })
  })
  onCleanup(() => session?.dispose())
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
        onInput={() => session?.changed()}
        onSubmit={(e: SubmitEvent) => session?.submit(e)}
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
