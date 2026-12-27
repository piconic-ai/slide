/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { deckTitles } from './pages'
import {
  hiddenRevision,
  panelText,
  publicationAction,
  publicationNotices,
  type PanelView,
} from '../publication/panel'
import { FrameHelpMark } from '@/components/FrameHelpMark'
import { SlidePreview } from '@/components/SlidePreview'
import { StatusChip } from '@/components/StatusChip'
import { messages, type Lang } from '../site/i18n'
import { CopyField } from '@/components/CopyField'
import type { Handle } from '../share/handle'
import type { DeckSlug } from './deck-id'
import { articleFrame, type ArticleSummary } from './article-frame'
import { linkPlacesOf, linksFrame } from './links-frame'
import { placedPagesOf } from './placed-pages-frame'
import type { LinkNotice } from '../links/link'
import type { ShownLink } from '../links/link-page-store'
import type { StoredLink } from '../links/store'
import type { DeckEvent } from '../events/deck-event'
import { deletionFrame } from './deletion-frame'
import {
  metadataForms,
  metadataItem,
  metadataNotices,
  type MetadataView,
} from './metadata-frame'
import { downloadFrame } from './download-frame'
import type { DownloadLink } from '../site/download-links'
import { coloursFrame, type ColoursView } from './colours-frame'
import { editRow } from './edit-item'
import type { OpeningItem } from './edit-items'
import type { Publication } from '../publication/state'
import { firstVersionHref, versionRowsOf } from './slide-frame'
import { shareUrlFrame, urlNameNotice, type UrlName } from './share-url-frame'

const text = messages({
  ja: {
    back: '‹ スライドの管理',
    title: 'スライドの編集',
    publication: '公開',
    publicationButtons: {
      draft: '公開する',
      public: '公開を止める',
      paused: 'もう一度公開する',
    },
    preview: '読む人に見えるところ',
    open: '見る',
    source: '配布元',
    shareUrl: '共有 URL',
    copy: 'コピー',
    copied: 'コピーしました',
    verified:
      '配布元で確認コードを確かめ、元の登録を削除して、この資料をあなたの下書きとして登録しました。説明文に書き足した確認コードは、消してかまいません。',
  },
  en: {
    back: '‹ Your slides',
    title: 'Edit slide',
    publication: 'Publishing',
    publicationButtons: {
      draft: 'Publish',
      public: 'Stop publishing',
      paused: 'Publish again',
    },
    preview: 'What readers see',
    open: 'View',
    source: 'Source',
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
  source:
    | 'hosted'
    | {
        kind: 'external'
        state: Publication['kind']
        url: string
      }
  metadata: MetadataView
  name: string
  /** Its colours, and the cover they are shown around. */
  look: Pick<ColoursView, 'colours' | 'coverUrl'>
  shareUrl: string | null
  /** What the deletion field asks the author to type. */
  deletionConfirm: string
  /** Whether the URL name may still be changed, and what the last change came to. */
  urlName: UrlName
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
 * The first lines of an external slide: whether it is public, with the button
 * that changes it, and where it lives. It has no versions here.
 */
function externalRows(
  view: DeckPageView,
  source: Exclude<DeckPageView['source'], 'hosted'>,
  lang: Lang,
) {
  const t = text[lang]
  const isPublic = source.state === 'public'
  return (
    <>
      {!view.publication.takedown &&
        editRow(
          {
            frame: 'publication',
            name: t.publication,
            help: <FrameHelpMark mark="deck-slide" lang={lang} />,
          },
          <>
            <p class="edit-row-text">
              <StatusChip state={source.state}>
                {panelText[lang].states[source.state]}
              </StatusChip>
            </p>
            <form method="post" action={publicationAction(view.slug)}>
              {hiddenRevision(view.publication.state)}
              <PageButton
                variant={isPublic ? 'outline' : 'default'}
                type="submit"
                name="action"
                value={isPublic ? 'pause_external' : 'publish_external'}
              >
                {t.publicationButtons[source.state]}
              </PageButton>
            </form>
          </>,
        )}
      {editRow(
        { frame: 'source', name: t.source },
        <p class="edit-row-text">
          <a href={source.url} rel="noopener noreferrer" target="_blank">
            {source.url}
          </a>
        </p>,
      )}
      {isPublic &&
        view.shareUrl &&
        editRow(
          { frame: 'share-url', name: t.shareUrl },
          <>
            <label class="visually-hidden" for="external-share-url">
              {t.shareUrl}
            </label>
            <CopyField
              __instanceId="CopyField_external"
              id="external-share-url"
              value={view.shareUrl}
              label={t.copy}
              copied={t.copied}
            />
          </>,
        )}
    </>
  )
}

/**
 * Where the slides are seen; an external one has its own address (F47-AC61). What
 * the operator hid is not shown to its author either.
 */
const previewHref = (view: DeckPageView) => {
  if (view.publication.takedown) return null
  return view.source === 'hosted'
    ? firstVersionHref(view.slug, view.handle, view.publication)
    : view.shareUrl
}

/**
 * The page of one of the author's slides: what readers see at the top of its
 * page, and beside it one line for each thing that can be changed, in the order
 * of F03-AC257. A line says what it is now. It has its button at hand, or opens
 * in place; `open` is the one that is open when the page comes.
 */
export const deckPageBody = (
  view: DeckPageView,
  open: OpeningItem | null,
  lang: Lang,
) => {
  const t = text[lang]
  const words = {
    slug: view.slug,
    name: view.name,
    hosted: view.source === 'hosted',
    metadata: view.metadata,
  }
  return (
    <div class="deck-page" data-deck-editor>
      <p>
        <a class="back-link" href={routeOf('GET /my/slides')}>
          {t.back}
        </a>
      </p>
      <h1>{t.title}</h1>
      <div class="edit-notices">
        {view.authorshipVerified && (
          <Notice tone="success" role="status">
            {t.verified}
          </Notice>
        )}
        {metadataNotices(view.metadata, lang)}
        {urlNameNotice(view.urlName, lang)}
        {publicationNotices(view.publication, lang)}
        {view.frameWarning && <p role="status">{view.frameWarning}</p>}
      </div>
      {metadataForms(words)}
      <div class="edit-columns">
        <SlidePreview
          __instanceId="SlidePreview_deck"
          heading={t.preview}
          view={t.open}
          href={previewHref(view)}
          title={view.name}
          description={view.metadata.description}
          colours={view.look.colours}
          coverUrl={view.look.coverUrl}
        />
        <div class="edit-items">
          {view.source === 'hosted'
            ? versionRowsOf(view.slug, view.handle, view.publication, lang)
            : externalRows(view, view.source, lang)}
          {metadataItem('title', words, open, lang)}
          {metadataItem('description', words, open, lang)}
          {shareUrlFrame(
            { slug: view.slug, shareUrl: view.shareUrl, ...view.urlName },
            open,
            lang,
          )}
          {coloursFrame(
            { slug: view.slug, title: view.name, ...view.look },
            open,
            lang,
          )}
          {articleFrame(view.slug, view.article, lang)}
          {linksFrame(
            {
              slug: view.slug,
              links: view.links.list,
              places: linkPlacesOf(view.links.list, view.events, view.shown),
              notice: view.links.notice,
              pages: placedPagesOf(view.links.list, view.events, view.shown),
            },
            open,
            lang,
          )}
          {downloadFrame(view.downloads ?? [], open, lang)}
          {deletionFrame(
            { deck: view.slug, confirm: view.deletionConfirm },
            open,
            lang,
          )}
        </div>
      </div>
    </div>
  )
}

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
