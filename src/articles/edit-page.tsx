/** @jsxImportSource hono/jsx */
import { PageTextarea } from '@/components/ui/textarea/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { ArticleEditor } from '@/components/ArticleEditor'
import { editorText as text } from './editor-text'
import type { HtmlEscapedString } from 'hono/utils/html'
import { messages, type Lang } from '../site/i18n'
import { stateOf } from './article'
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

/** The page title of the editing page. */
export const editTitle = (lang: Lang) => text[lang].title

const numbers = new Intl.NumberFormat('en-US')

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
  return (
    <Notice tone={bad ? 'danger' : 'success'} role={bad ? 'alert' : 'status'}>
      {words}
    </Notice>
  )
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
        <a
          class="back-link"
          href={routeOf('GET /my/slides/:deck', {
            params: { deck: view.slug },
          })}
        >
          {t.back(view.deckName)}
        </a>
        <PageButton
          variant="outline"
          type="submit"
          form="article-form"
          name="action"
          value="preview"
        >
          {t.preview}
        </PageButton>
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
            action={routeOf('POST /my/slides/:deck/article', {
              params: { deck: view.slug },
            })}
            data-unsaved={String(unsaved)}
          >
            <input
              type="hidden"
              name="revision"
              value={String(view.revision ?? '')}
            />
            <PageTextarea
              className="article-input"
              id="article-body"
              name="body"
              rows={24}
              spellcheck={false}
              aria-label={t.body}
              placeholder={t.placeholder}
            >
              {'\n' + view.body}
            </PageTextarea>
            {(state === 'published' || state === 'pending') && (
              <div class="article-actions">
                <PageButton type="submit" name="action" value="update">
                  {t.update}
                </PageButton>
                <PageButton
                  variant="outline"
                  type="submit"
                  name="action"
                  value="discard"
                >
                  {t.discard}
                </PageButton>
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
    <Notice tone="danger" role="alert">
      {refusalText[lang][reason]}
    </Notice>
    <a
      class="back-link"
      href={routeOf('GET /my/slides/:deck', { params: { deck: slug } })}
    >
      {refusalText[lang].back}
    </a>
  </>
)
