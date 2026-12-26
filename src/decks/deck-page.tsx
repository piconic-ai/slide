/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { deckTitles } from './pages'
import {
  hiddenRevision,
  publicationAction,
  publicationNotices,
  type PanelView,
} from '../publication/panel'
import { messages, type Lang } from '../site/i18n'
import { CopyField } from '@/components/CopyField'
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
import { metadataFrame, type MetadataView } from './metadata-frame'
import { downloadFrame } from './download-frame'
import type { DownloadLink } from '../site/download-links'
import { coloursFrame, type ColoursView } from './colours-frame'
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
    external: 'スライド',
    source: '配布元',
    preview: '作者用プレビュー',
    shareUrl: '共有 URL',
    copy: 'コピー',
    copied: 'コピーしました',
    verified:
      '配布元で確認コードを確かめ、元の登録を削除して、この資料をあなたの下書きとして登録しました。説明文に書き足した確認コードは、消してかまいません。',
  },
  en: {
    back: '‹ Your slides',
    title: 'Edit slide',
    publish: 'Publish',
    pause: 'Stop publishing',
    open: 'View',
    external: 'Slides',
    source: 'Source',
    preview: 'Author preview',
    shareUrl: 'Share URL',
    copy: 'Copy',
    copied: 'Copied',
    verified:
      'The verification code was found on the original page. The earlier registration was deleted and this document is now your draft. You may remove the code from the description.',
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
  /** Whether the author just proved the document theirs (F47-AC54). */
  authorshipVerified?: boolean
  source: 'hosted' | { kind: 'external'; published: boolean; url: string }
  metadata: MetadataView
  name: string
  /** Its colours, and the cover they are shown around. */
  look: Pick<ColoursView, 'colours' | 'coverUrl'>
  shareUrl: string | null
  /** What the deletion field asks the author to type. */
  deletionConfirm: string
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
 * - the way back, the title, and the title and description open for
 *   editing;
 * - the slides: their versions with where publication stands, and the drop
 *   zone for a new version;
 * - before publication only, the way to change the end of the URL;
 * - the colours of the slide's page;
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
      <a class="back-link" href={routeOf('GET /my/slides')}>
        {text[lang].back}
      </a>
    </p>
    <div class="deck-head" data-deck-frame="title">
      <h1>{view.name}</h1>
      {metadataFrame(
        {
          slug: view.slug,
          name: view.name,
          hosted: view.source === 'hosted',
          metadata: view.metadata,
        },
        lang,
      )}
    </div>
    {view.authorshipVerified && (
      <Notice tone="success" role="status">
        {text[lang].verified}
      </Notice>
    )}
    {view.frameWarning && <p role="status">{view.frameWarning}</p>}
    {view.source === 'hosted' ? (
      slideFrame(view.slug, view.handle, view.publication, lang)
    ) : (
      <section class="panel" data-deck-frame="slide">
        {/* Named as the hosted frame is; where the document lives shows under it. */}
        <h2>{text[lang].external}</h2>
        <p class="external-source">
          {text[lang].source}:{' '}
          <a href={view.source.url} rel="noopener noreferrer" target="_blank">
            {view.source.url}
          </a>
        </p>
        {publicationNotices(view.publication, lang)}
        {view.source.published && view.shareUrl && (
          <PageField id="external-share-url" label={text[lang].shareUrl}>
            <CopyField
              __instanceId="CopyField_external"
              id="external-share-url"
              value={view.shareUrl}
              label={text[lang].copy}
              copied={text[lang].copied}
            />
          </PageField>
        )}
        {!view.publication.takedown && (
          <div class="external-actions">
            <form method="post" action={publicationAction(view.slug)}>
              {hiddenRevision(view.publication.state)}
              <PageButton
                variant={view.source.published ? 'outline' : 'default'}
                type="submit"
                name="action"
                value={
                  view.source.published ? 'pause_external' : 'publish_external'
                }
              >
                {view.source.published ? text[lang].pause : text[lang].publish}
              </PageButton>
            </form>
            {/* Its own address, where the author alone sees it until it is public (F47-AC49). */}
            {view.shareUrl && (
              <a class="button-secondary" href={view.shareUrl}>
                {view.source.published ? text[lang].open : text[lang].preview}
              </a>
            )}
          </div>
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
    {coloursFrame({ slug: view.slug, title: view.name, ...view.look }, lang)}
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
    {deletionFrame({ deck: view.slug, confirm: view.deletionConfirm }, lang)}
  </div>
)

export function deletionMismatchBody(deck: string, lang: Lang) {
  const t = deckTitles(lang)
  return (
    <>
      <h1>{t.deleteFailedTitle}</h1>
      <Notice tone="danger">{t.deleteMismatch}</Notice>
      <p>
        <a href={routeOf('GET /my/slides/:deck', { params: { deck } })}>
          {t.backToDeck}
        </a>
      </p>
    </>
  )
}
