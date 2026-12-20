'use client'

import { routeOf } from '@/zero/shared'
import {
  createSignal,
  createMutation,
  http,
  onMount,
  onCleanup,
} from '@barefootjs/client'
import { StatusChip } from './StatusChip'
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
  const renderUrl = routeOf('POST /my/slides/:deck/article/render', {
    params: { deck: props.slug },
  })
  const [pending, setPending] = createSignal(props.state === 'pending')
  const [status, setStatus] = createSignal('')
  let root: HTMLElement
  let fields: ReturnType<typeof editorControls>
  let session: ReturnType<typeof articleEditorSession> | undefined
  const [, write] = createMutation(() =>
    http.post<unknown>(
      routeOf('POST /my/slides/:deck/article/autosave', {
        params: { deck: props.slug },
      }),
      articleSaveFields(fields),
      {
        credentials: 'same-origin',
      },
    ),
  )
  onMount(() => {
    fields = editorControls(root)
    session = articleEditorSession(fields, renderUrl, {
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
            <StatusChip state={props.state === 'draft' ? 'draft' : 'public'}>
              {props.state === 'draft' ? t.draft : t.published}
            </StatusChip>
          )}
          {props.state !== 'none' && (
            <StatusChip state="paused" pendingChip hidden={!pending()}>
              {t.pending}
            </StatusChip>
          )}
        </span>
        <span className="article-saved" data-autosave-status="" role="status">
          {status()}
        </span>
        <a
          className="article-guide"
          href={routeOf('GET /help/:aim/:slug', {
            params: { aim: 'articles', slug: 'markdown' },
          })}
        >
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
