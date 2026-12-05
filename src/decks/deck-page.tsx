/** @jsxImportSource hono/jsx */
import { deckTitles } from './pages'
import {
  hiddenRevision,
  publicationAction,
  publicationNotices,
  type PanelView,
} from '../publication/panel'
import { messages, type Lang } from '../site/i18n'
import type { Handle } from '../share/handle'
import type { DeckSlug } from './deck-id'
import { articleFrame, type ArticleSummary } from './article-frame'
import { linkPlacesOf, linksFrame } from './links-frame'
import { placedPagesFrame, placedPagesOf } from './placed-pages-frame'
import type { LinkNotice } from '../links/link'
import type { ShownLink } from '../links/link-page-store'
import type { StoredLink } from '../links/store'
import type { DeckEvent } from '../events/deck-event'
import { deletionFrame } from './deletion-frame'
import { downloadFrame } from './download-frame'
import type { DownloadLink } from '../site/download-links'
import { slideFrame } from './slide-frame'
import { shareUrlFrame } from './share-url-frame'
import type { SlugNotice } from './slug-name'

const text = messages({
  ja: {
    back: '‹ スライドの管理',
    title: 'スライドの編集',
    publish: '公開する',
    pause: '公開を止める',
    open: '見る',
  },
  en: {
    back: '‹ Your slides',
    title: 'Edit slide',
    publish: 'Publish',
    pause: 'Stop publishing',
    open: 'View',
  },
})

/** The page title of the editing page of one slide. */
export const deckPageTitle = (lang: Lang) => text[lang].title

/** What the page of one of the author's slides shows. */
export type DeckPageView = Readonly<{
  slug: DeckSlug
  /** The author's handle; without one there is no viewer to open. */
  handle: Handle | null
  /** The title of the version shown, or the URL name before it has one. */
  frameWarning?: string | null
  source: 'hosted' | { kind: 'external'; published: boolean }
  description?: string
  name: string
  shareUrl: string | null
  /** Whether the URL name may still be changed, and what the last change came to. */
  urlName: Readonly<{ renamable: boolean; notice: SlugNotice | null }>
  publication: PanelView
  /** The deck's related links, and why the last one added was refused. */
  links: Readonly<{
    list: readonly StoredLink[]
    notice: LinkNotice | null
  }>
  /** The events the related links make the slide a talk of. */
  events: readonly DeckEvent[]
  /** The related links whose page of links shows. */
  shown: readonly ShownLink[]
  /** The article under the slides; null while there is none. */
  article: ArticleSummary | null
  /** What can be downloaded; none until work E fills it. */
  downloads?: readonly DownloadLink[]
}>

/**
 * The page of one of the author's slides, in one column. What it shows is
 * what the author does here, in this order; each part is a frame of its own,
 * so that the feature behind it can change it alone:
 *
 * - the way back and the title;
 * - the slides: their versions with where publication stands, and the drop
 *   zone for a new version;
 * - before publication only, the way to change the end of the URL;
 * - the article, the related links and the pages they list the slide on;
 * - downloads, when there are any;
 * - deletion.
 *
 * The page shows no preview of the slides: a version row's "view" opens the
 * viewer, where they are seen.
 */
export const deckPageBody = (view: DeckPageView, lang: Lang) => (
  <div class="deck-page">
    <p>
      <a class="back-link" href="/my/slides">
        {text[lang].back}
      </a>
    </p>
    <div class="deck-head" data-deck-frame="title">
      <h1>{view.name}</h1>
      <details class="panel">
        <summary>
          {lang === 'ja' ? '題名・説明を編集' : 'Edit title and description'}
        </summary>
        <p>
          {lang === 'ja'
            ? '保存した項目は、新しい版を追加しても維持されます。'
            : 'Each saved field is kept when you add a new version.'}
        </p>
        <form method="post" action={'/my/slides/' + view.slug + '/metadata'}>
          <label>
            {lang === 'ja' ? 'スライドの題名' : 'Slide title'}
            <input name="value" value={view.name} maxlength={200} required />
          </label>
          <button class="button-secondary" name="field" value="title">
            {lang === 'ja' ? '題名を保存' : 'Save title'}
          </button>
        </form>
        <form method="post" action={'/my/slides/' + view.slug + '/metadata'}>
          <label for="slide-description">
            {lang === 'ja' ? 'スライドの説明' : 'Slide description'}
          </label>
          <textarea id="slide-description" name="value" maxlength={300}>
            {view.description ?? ''}
          </textarea>
          <button class="button-secondary" name="field" value="description">
            {lang === 'ja' ? '説明を保存' : 'Save description'}
          </button>
        </form>
      </details>
    </div>
    {view.frameWarning && <p role="status">{view.frameWarning}</p>}
    {view.source === 'hosted' ? (
      slideFrame(view.slug, view.handle, view.publication, lang)
    ) : (
      <section class="panel" data-deck-frame="slide">
        {publicationNotices(view.publication, lang)}
        {!view.publication.takedown && (
          <form method="post" action={publicationAction(view.slug)}>
            {hiddenRevision(view.publication.state)}
            <button
              class="button-primary"
              type="submit"
              name="action"
              value={
                view.source.published ? 'pause_external' : 'publish_external'
              }
            >
              {view.source.published ? text[lang].pause : text[lang].publish}
            </button>
          </form>
        )}
        {!view.source.published && !view.publication.takedown && (
          <a href={'/my/slides/' + view.slug + '/preview'}>
            {lang === 'ja' ? '作者用プレビュー' : 'Author preview'}
          </a>
        )}
        {view.source.published && view.shareUrl && (
          <a href={view.shareUrl}>{text[lang].open}</a>
        )}
      </section>
    )}
    {shareUrlFrame(
      {
        slug: view.slug,
        shareUrl: view.shareUrl,
        ...view.urlName,
      },
      lang,
    )}
    {articleFrame(view.slug, view.article, lang)}
    {linksFrame(
      {
        slug: view.slug,
        links: view.links.list,
        places: linkPlacesOf(view.links.list, view.events, view.shown),
        notice: view.links.notice,
      },
      lang,
    )}
    {placedPagesFrame(
      placedPagesOf(view.links.list, view.events, view.shown),
      lang,
    )}
    {downloadFrame(view.downloads ?? [], lang)}
    {deletionFrame(view.slug, lang)}
  </div>
)

export function deletionMismatchBody(deck: string, lang: Lang) {
  const t = deckTitles(lang)
  return (
    <>
      <h1>{t.deleteFailedTitle}</h1>
      <p class="notice-danger">{t.deleteMismatch}</p>
      <p>
        <a href={`/my/slides/${deck}`}>{t.backToDeck}</a>
      </p>
    </>
  )
}
