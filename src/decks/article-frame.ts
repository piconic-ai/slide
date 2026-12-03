import { html } from 'hono/html'
import { dayFormats } from '../share/dates'
import { frameHelpMark } from '../help/frame-links'
import { messages, type Lang } from '../site/i18n'
import { stateOf, type ArticleState } from '../articles/article'
import { editorText as text } from '../articles/editor-text'
import { MAX_ARTICLE_CHARS } from '../articles/markdown'
import type { StoredArticle } from '../articles/store'

/** What the page of one slide knows of its article. */
export type ArticleSummary = Readonly<{
  article: StoredArticle
  /** The body's length in characters. */
  length: number
}>

const numbers = new Intl.NumberFormat('en-US')

/** The state tags: draft, published, and published with an edit not shown yet. */
const stateChips = (state: ArticleState, lang: Lang) =>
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

/**
 * The frame on the page of one slide: whether it has an article, in what
 * state, when it was saved and how long it is, and the way to the editing
 * page.
 */
export function articleFrame(
  slug: string,
  summary: ArticleSummary | null,
  lang: Lang,
) {
  const t = text[lang]
  const article = summary?.article ?? null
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
        summary
          ? html`<span class="article-frame-info">
              ${t.lastSaved(dayFormats[lang].format(new Date(summary.article.updatedAt * 1000)))}
              ·
              ${t.length(numbers.format(summary.length), numbers.format(MAX_ARTICLE_CHARS))}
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
