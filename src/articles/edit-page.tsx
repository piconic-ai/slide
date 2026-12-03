/** @jsxImportSource hono/jsx */
import { ArticleEditor } from '@/components/ArticleEditor'
import { editorText as text } from './editor-text'
import { html } from 'hono/html'
import type { HtmlEscapedString } from 'hono/utils/html'
import { dayFormats } from '../share/dates'
import { frameHelpMark } from '../help/frame-links'
import { messages, type Lang } from '../site/i18n'
import { stateOf, type ArticleState } from './article'
import { MAX_ARTICLE_CHARS } from './markdown'
import type { StoredArticle } from './store'

type Markup = HtmlEscapedString | Promise<HtmlEscapedString>

/** What the editing page tells the author about what they just did. */
export type EditNotice =
  | 'updated'
  | 'discarded'
  | 'too_long'
  | 'empty'
  | 'stale'

/** What the editing page shows. */
export type EditView = Readonly<{
  slug: string
  /** The title of the slides, or their URL name. */
  deckName: string
  /** What is kept; null before the first save. */
  article: StoredArticle | null
  /** The text in the box: what the author edits, or what they just sent. */
  body: string
  /** The revision the page loads; a save names it, so a stale one is found. */
  revision: number | null
  /** The article as the viewer draws it, for beside the box; null when too long. */
  pane: Markup | null
  notice: EditNotice | null
}>

/** The page title of the editing page, for renderPage. */
export const editTitle = (lang: Lang) => text[lang].title

const numbers = new Intl.NumberFormat('en-US')

/** The state tags: draft, published, and published with an edit not shown yet. */
export const stateChips = (state: ArticleState, lang: Lang) =>
  state === 'none'
    ? ''
    : html`<span
          class="status-chip ${state === 'draft' ? 'status-draft' : 'status-public'}"
          >${state === 'draft' ? text[lang].draft : text[lang].published}</span
        >
        <span
          class="status-chip status-paused"
          data-pending-chip
          ${state === 'pending' ? '' : html`hidden`}
          >${text[lang].pending}</span
        >`

function notice(view: EditView, lang: Lang) {
  const t = text[lang]
  if (view.notice === null) return ''
  const words = {
    updated: t.updated,
    discarded: t.discarded,
    too_long: t.tooLong(numbers.format(MAX_ARTICLE_CHARS)),
    empty: t.empty,
    stale: t.stale,
  }[view.notice]
  const bad =
    view.notice === 'too_long' ||
    view.notice === 'empty' ||
    view.notice === 'stale'
  return html`<p
    class="${bad ? 'notice-danger' : 'notice-success'}"
    role="${bad ? 'alert' : 'status'}"
  >
    ${words}
  </p>`
}

/** The server provides the form and initial preview before the editor hydrates. */
export function editBody(view: EditView, lang: Lang) {
  const t = text[lang]
  const state = stateOf(view.article)
  const unsaved =
    view.body !== (view.article?.draftBody ?? view.article?.body ?? '')
  return (
    <div
      class="article-edit"
      data-article-edit=""
      data-deck={view.slug}
      data-stopped={view.notice === 'stale' ? 'true' : 'false'}
    >
      <div class="article-top">
        <a class="back-link" href={`/my/slides/${view.slug}`}>
          {t.back(view.deckName)}
        </a>
        <button
          class="button-secondary"
          type="submit"
          form="article-form"
          name="action"
          value="preview"
        >
          {t.preview}
        </button>
      </div>
      <h1 class="visually-hidden">{t.title}</h1>
      {notice(view, lang)}
      <ArticleEditor
        lang={lang}
        slug={view.slug}
        state={state}
        unsaved={unsaved}
        stale={view.notice === 'stale'}
      >
        <>
          <form
            id="article-form"
            method="post"
            action={`/my/slides/${view.slug}/article`}
            data-unsaved={String(unsaved)}
          >
            <input
              type="hidden"
              name="revision"
              value={String(view.revision ?? '')}
            />
            <textarea
              class="article-input"
              id="article-body"
              name="body"
              rows={24}
              spellcheck={false}
              aria-label={t.body}
              placeholder={t.placeholder}
            >
              {'\n' + view.body}
            </textarea>
            {(state === 'published' || state === 'pending') && (
              <div class="article-actions">
                <button
                  class="button-primary"
                  type="submit"
                  name="action"
                  value="update"
                >
                  {t.update}
                </button>
                <button
                  class="button-secondary"
                  type="submit"
                  name="action"
                  value="discard"
                >
                  {t.discard}
                </button>
              </div>
            )}
          </form>
          <aside
            class="article-pane"
            data-article-pane=""
            aria-label={t.preview}
          >
            {view.pane ?? ''}
          </aside>
        </>
      </ArticleEditor>
    </div>
  )
}

/**
 * The frame on the page of one slide: whether it has an article, in what
 * state, when it was saved and how long it is, and the way to the editing
 * page.
 */
export function articleFrameBody(
  slug: string,
  article: StoredArticle | null,
  length: number,
  lang: Lang,
) {
  const t = text[lang]
  const state = stateOf(article)
  return html`<section
    class="panel panel-compact panel-with-help"
    data-deck-frame="article"
  >
    ${frameHelpMark('deck-article', lang)}
    <div class="article-frame-head">
      <h2>${t.heading}</h2>
      ${stateChips(state, lang)}
      ${
        article
          ? html`<span class="article-frame-info">
              ${t.lastSaved(dayFormats[lang].format(new Date(article.updatedAt * 1000)))}
              ·
              ${t.length(numbers.format(length), numbers.format(MAX_ARTICLE_CHARS))}
            </span>`
          : ''
      }
      <div class="article-frame-actions">
        <a class="button-secondary" href="/my/slides/${slug}/article"
          >${article ? frameText[lang].edit : frameText[lang].write}</a
        >
        ${article ? publicationForm(slug, article, state, lang) : ''}
      </div>
    </div>
    <style>
      /* One row where it fits: the heading, the state and what was saved on the
         left, the buttons at the right end; the buttons go under on a narrow
         screen. */
      .article-frame-head {
        padding-right: 40px;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 12px;
      }
      .article-frame-head h2,
      .article-frame-head .status-chip {
        margin: 0;
      }
      .article-frame-info {
        color: var(--muted-foreground);
        font-size: 13px;
        line-height: 1.6;
      }
      .article-frame-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px 12px;
        margin-left: auto;
      }
      .article-frame-actions form {
        margin: 0;
      }
    </style>
  </section>`
}

/**
 * Publishing the saved article, or stopping it, from the slide's page. The
 * button acts on what is kept, not on the box of the editing page, at the
 * revision this page was drawn at: a page that is behind is refused.
 */
function publicationForm(
  slug: string,
  article: StoredArticle,
  state: ArticleState,
  lang: Lang,
) {
  const t = text[lang]
  const draft = state === 'draft'
  return html`<form
    method="post"
    action="/my/slides/${slug}/article/publication"
  >
    <input type="hidden" name="revision" value="${String(article.revision)}" />
    <button
      class="${draft ? 'button-primary' : 'button-secondary'}"
      type="submit"
      name="action"
      value="${draft ? 'publish' : 'unpublish'}"
      data-once
    >
      ${draft ? t.publish : t.unpublish}
    </button>
  </form>`
}

const refusalText = messages({
  ja: {
    title: '操作できませんでした',
    stale:
      '別のタブで更新されています。スライドの管理画面を再読み込みして、もう一度試してください。何も変わっていません。',
    empty:
      '本文が空です。記事を書いてから公開してください。何も変わっていません。',
    back: 'スライドの管理に戻る',
  },
  en: {
    title: 'Could not do that',
    stale:
      'It was updated in another tab. Reload the slide’s page and try again. Nothing changed.',
    empty:
      'The text is empty. Write the article before you publish it. Nothing changed.',
    back: 'Back to the slide’s page',
  },
})

/** What the slide's page says when a button of its article frame is refused. */
export const refusalBody = (
  slug: string,
  reason: 'stale' | 'empty',
  lang: Lang,
) => (
  <>
    <h1>{refusalText[lang].title}</h1>
    <p class="notice-danger" role="alert">
      {refusalText[lang][reason]}
    </p>
    <p>
      <a href={`/my/slides/${slug}`}>{refusalText[lang].back}</a>
    </p>
  </>
)

const frameText = messages({
  ja: {
    edit: '記事を編集する',
    write: '記事を書く',
  },
  en: {
    edit: 'Edit the article',
    write: 'Write the article',
  },
})
