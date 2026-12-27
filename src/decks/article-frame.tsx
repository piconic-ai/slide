/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { StatusChip } from '@/components/StatusChip'
import { PublicationSubmit } from '@/components/PublicationSubmit'
import { dayFormats } from '../share/dates'
import { FrameHelpMark } from '@/components/FrameHelpMark'
import { messages, type Lang } from '../site/i18n'
import { stateOf, type ArticleState } from '../articles/article'
import { editorText as text } from '../articles/editor-text'
import { MAX_ARTICLE_CHARS } from '../articles/markdown'
import type { StoredArticle } from '../articles/store'
import { editRow } from './edit-item'

/** What the page of one slide knows of its article. */
export type ArticleSummary = Readonly<{
  article: StoredArticle
  /** The body's length in characters. */
  length: number
}>

const numbers = new Intl.NumberFormat('en-US')

/** The state tags: draft, published, and published with an edit not shown yet. */
const stateChips = (state: ArticleState, lang: Lang) =>
  state === 'none' ? null : (
    <>
      <StatusChip state={state === 'draft' ? 'draft' : 'public'}>
        {state === 'draft' ? text[lang].draft : text[lang].published}
      </StatusChip>
      <StatusChip state="paused" pendingChip hidden={state !== 'pending'}>
        {text[lang].pending}
      </StatusChip>
    </>
  )

/**
 * The line on the page of one slide: whether it has an article, in what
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
  return editRow(
    {
      frame: 'article',
      name: t.heading,
      help: <FrameHelpMark mark="deck-article" lang={lang} />,
    },
    <>
      <p class="edit-row-text">
        {summary ? (
          <>
            {stateChips(state, lang)}{' '}
            <span class="edit-row-note">
              {t.lastSaved(
                dayFormats[lang].format(
                  new Date(summary.article.updatedAt * 1000),
                ),
              )}
              ·
              {t.length(
                numbers.format(summary.length),
                numbers.format(MAX_ARTICLE_CHARS),
              )}
            </span>
          </>
        ) : (
          <span class="edit-row-note">{frameText[lang].none}</span>
        )}
      </p>
      <a
        class="button-secondary"
        href={routeOf('GET /my/slides/:deck/article', {
          params: { deck: slug },
        })}
      >
        {article ? frameText[lang].edit : frameText[lang].write}
      </a>
      {article ? publicationForm(slug, article, state, lang) : null}
    </>,
  )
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
  return (
    <form
      method="post"
      action={routeOf('POST /my/slides/:deck/article/publication', {
        params: { deck: slug },
      })}
    >
      <input type="hidden" name="revision" value={String(article.revision)} />
      <PublicationSubmit
        __instanceId="PublicationSubmit_article"
        label={draft ? t.publish : t.unpublish}
        className={draft ? 'button-primary' : 'button-secondary'}
        articleAction={draft ? 'publish' : 'unpublish'}
      />
    </form>
  )
}

const frameText = messages({
  ja: {
    none: 'まだありません',
    edit: '記事を編集する',
    write: '記事を書く',
  },
  en: {
    none: 'Not written yet',
    edit: 'Edit the article',
    write: 'Write the article',
  },
})
