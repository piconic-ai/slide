/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { deadEnd } from '../site/dead-end'
import { everyVersion } from '../preview/content-hosts'
import { loginPrompt } from '../site/login-prompt'
import type { Context } from 'hono'
import { servicePage } from '../site/service-page'
import { html, raw } from 'hono/html'
import {
  signedOutFollowLink,
  viewerFollowLabels,
  type ViewerAuthorState,
} from '../follows/pages'
import { messages, type Lang } from '../site/i18n'
import { SERVICE_NAME } from '../site/service'
import { langOf } from '../site/lang'
import { SERVICE_PAGE_POLICY } from '../site/shell'
import { embedCodeOf } from '../embed/code'
import { DeckCover } from '@/components/DeckCover'
import { oembedUrl } from '../embed/oembed'
import {
  viewerActions,
  viewerNote,
  viewerNotes,
  viewerEditLink,
  viewerScreens,
  type ViewerActionsView,
  viewerMuteLabels,
  signedOutMuteLink,
} from './viewer-actions'
import type { FirstPicture } from './first-picture'
import { WORDS_KEPT } from './slides-first'
import { viewerAuthor, viewerEvent } from './viewer-author'
import { slidePageFrame } from './slide-page-frame'
import { hasTranslatedPage } from '../articles/markdown'
import type { ViewerArticle } from '../articles/viewer-article'
import type { ViewerNote } from '../sticky-notes/viewer-list'
import { viewerArticleFrame } from './viewer-article-frame'
import { relatedFrameSources, xPostId } from './x-post'
import { NoteUndoToast } from '@/components/NoteUndoToast'
import { ViewerPostFrames } from '@/components/ViewerPostFrames'
import { linkRowOf, type LinkRow } from './link-row'
import { viewerLinksFrame } from './viewer-links-frame'
import type { ViewerLink } from './viewer-parts-store'
import { eventAndLinks, type ViewerEvent } from './viewer-event'
import { ViewerFollow } from '@/components/ViewerFollow'
import { ViewerMute } from '@/components/ViewerMute'
import { ListTitleTranslation } from '@/components/ListTitleTranslation'
import type { SlideColours } from '../decks/slide-colours'
import type { ReceiveCaps } from '../translations/receive-caps'
import type { KeptWords } from '../translations/shown-words'
import { ViewerLists } from '@/components/ViewerLists'
import { ViewerPageNav } from '@/components/ViewerPageNav'
import { SLIDE_TITLE } from './opened-slide-page'
import { pageNavText } from './page-nav-text'
import { ViewerTranslation } from '@/components/ViewerTranslation'
import { ViewerDeckFrame } from '@/components/ViewerDeckFrame'
import { PublicationSubmit } from '@/components/PublicationSubmit'
import { OwnerPreview } from '@/components/OwnerPreview'
import { linkCheckPrompt } from './link-check-prompt'
import { ViewerOffline } from '@/components/ViewerOffline'
import { offlineShell, storedBandSlot } from '../offline/shell-pages'
import { VIEWER_ATTRIBUTE } from '../offline/limits'
import { holdMark } from './viewer-translation-hold'
import { noticeCandidates } from './viewer-translation-candidates'
import type { KeptPages } from './kept-slides'
import { comesTranslated, type KeptText } from './kept-text'
import { asksForDescription, asksForTitle } from './viewer-text-translation'
import { WORDS_SWITCH } from './words-switch'

const text = messages({
  ja: {
    articlePreview: 'プレビューです。まだ保存していません。',
    backToEditing: '編集に戻る',
    translationLabel: WORDS_SWITCH.ja,
    translationNotice: '英語から自動翻訳',
    translationPending: '翻訳しています…',
    exitFullscreen: '全画面を閉じる',
    previewDraft: 'まだ公開していません。いまはあなただけが見ています。',
    previewPaused: '公開を止めています。いま読者には見えません。',
    previewNewer: 'いま見ているのは、まだ公開していない新しい版です。',
    publishDraft: '公開する',
    publishPaused: 'もう一度公開する',
    publishNewer: 'この版を公開する',
    previewUnavailable:
      'このブラウザでは、ここで確かめられません。公開すると、読者と同じように見られます。',
    previewExpired:
      '確認の有効期限が切れました。ページを読み込み直してください。',
    articlePreviewExpired:
      '「編集に戻る」から、もう一度プレビューを開いてください。',
    unavailableTitle: '資料は公開されていません',
    unavailableHeading: 'この資料は公開されていません',
    unavailableHint:
      'URL が正しいか、作者が公開を停止していないかを確認してください。',
    profileMissingTitle: 'ページが見つかりません',
    profileMissingHeading: 'このページは見つかりません',
    profileMissingHint: 'URL が正しいかを確認してください。',
  },
  en: {
    articlePreview: 'This is a preview. It is not saved yet.',
    backToEditing: 'Back to editing',
    translationLabel: WORDS_SWITCH.en,
    translationNotice: 'Auto-translated from Japanese',
    translationPending: 'Translating…',
    exitFullscreen: 'Exit full screen',
    previewDraft: 'Not public yet. Only you can see this now.',
    previewPaused: 'Publishing is paused. Readers cannot see this now.',
    previewNewer: 'You are looking at a new version that is not public yet.',
    publishDraft: 'Publish',
    publishPaused: 'Publish again',
    publishNewer: 'Publish this version',
    previewUnavailable:
      'This browser cannot show it here. Once published, it opens as readers see it.',
    previewExpired: 'The time to check this has run out. Reload the page.',
    articlePreviewExpired:
      'Select “Back to editing” and open the preview again.',
    unavailableTitle: 'Slides not available',
    unavailableHeading: 'These slides are not available',
    unavailableHint:
      'Check that the URL is correct, or the author may have stopped sharing them.',
    profileMissingTitle: 'Page not found',
    profileMissingHeading: 'This page was not found',
    profileMissingHint: 'Check that the URL is correct.',
  },
})

/**
 * The viewer runs only service markup and its own script. Author files load
 * in the iframe from the deployment's origin. The frame may also load the
 * service's own page that hands a followed share link to the viewer; see
 * followedLinkPage. Images are the service's own, the pictures of the
 * author and of the signed-in reader, which the service serves itself, and the covers of
 * the decks on either side of a citation. A deck may name one of its own
 * files as its cover, and the cards change when the reader mutes an author,
 * so any deployment origin may give an image. No cited deck is framed.
 */
export const viewerPolicy = (
  contentOrigin: string,
  contentBase: URL,
  /** Owner-only slides open by a form to their origin; nothing else does. */
  launching = false,
  /** The article preview's way back is a form to this origin alone. */
  formsToSelf = false,
  links: readonly { href: string }[] = [],
) =>
  [
    "default-src 'none'",
    `frame-src ${relatedFrameSources(
      `${contentOrigin} 'self'`,
      links.map((link) => link.href),
    )}`,
    "script-src 'self'",
    "connect-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    `img-src 'self' ${everyVersion(contentBase)}`,
    "base-uri 'none'",
    // Owner-only slides open by a form to their origin (the launch), and the
    // notice above them publishes by a form to this origin.
    `form-action ${launching ? `${contentOrigin} 'self'` : formsToSelf ? "'self'" : "'none'"}`,
    "frame-ancestors 'none'",
  ].join('; ')

/**
 * The band above the article preview: what it is, and the way back to the
 * editing page, which sends the text along so none of it is lost.
 */
export const articlePreviewBand = (
  preview: Readonly<{
    action: string
    body: string
    revision: number | null
  }>,
  lang: Lang,
) => (
  <div class="viewer-notice" role="status" data-article-preview="">
    <p>{text[lang].articlePreview}</p>
    <form method="post" action={preview.action}>
      <input type="hidden" name="body" value={preview.body} />
      <input type="hidden" name="revision" value={preview.revision ?? ''} />
      <PageButton type="submit" name="action" value="write">
        {text[lang].backToEditing}
      </PageButton>
    </form>
  </div>
)

/** What the author is told above slides readers cannot see. */
export type PreviewNotice = Readonly<{
  kind: 'draft' | 'paused' | 'newer'
  /**
   * The publication form, the same as the deck page's. An uploaded slide
   * publishes the version shown; an external one has no versions.
   */
  publish: Readonly<
    | {
        source: 'hosted'
        action: string
        deploymentId: string
        revision: number
      }
    | { source: 'external'; action: string; revision: number }
  >
}>

const publishFields = (publish: PreviewNotice['publish']) =>
  publish.source === 'hosted' ? (
    <>
      <input type="hidden" name="action" value="publish" />
      <input type="hidden" name="deploymentId" value={publish.deploymentId} />
    </>
  ) : (
    <input type="hidden" name="action" value="publish_external" />
  )

/**
 * The band above slides only their author sees, wherever the slides live
 * (F47-AC61): what state they are in, and the button that publishes them and
 * comes back here. The way to the editing page stands with their name.
 */
export function authorBand(notice: PreviewNotice, lang: Lang) {
  const t = text[lang]
  const message = {
    draft: t.previewDraft,
    paused: t.previewPaused,
    newer: t.previewNewer,
  }[notice.kind]
  const label = {
    draft: t.publishDraft,
    paused: t.publishPaused,
    newer: t.publishNewer,
  }[notice.kind]
  const { publish } = notice
  return (
    <div class="viewer-notice" role="status" data-author-band="">
      <p>{message}</p>
      <form method="post" action={publish.action}>
        {publishFields(publish)}
        <input type="hidden" name="expectedRevision" value={publish.revision} />
        <input type="hidden" name="next" value="viewer" />
        <PublicationSubmit
          __instanceId="PublicationSubmit_viewer"
          label={label}
          className="button-primary"
        />
      </form>
    </div>
  )
}

/** Shown alike for missing, draft and paused decks. */
export const UNAVAILABLE_POLICY = SERVICE_PAGE_POLICY

/** Only the viewer may frame the page that hands it a followed link. */
export const followedLinkPolicy = (nonce: string) =>
  `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`

/**
 * Answers a share URL requested inside a frame. A deck cannot move the
 * viewer: its frame is sandboxed without top navigation. When a reader
 * follows a deck's link to another deck, the frame loads this page instead,
 * and its script asks the viewer to open the path. The viewer accepts the
 * request only from this origin and only for a share path, so a deck can
 * send readers to other decks here and nowhere else.
 */
export const followedLinkPage = (nonce: string) =>
  html`<!doctype html>
    <meta charset="utf-8" />
    <title>${SERVICE_NAME}</title>
    <script nonce="${nonce}">
      if (parent !== window)
        parent.postMessage(
          { type: 'slide:open', path: location.pathname },
          location.origin,
        )
    </script>`

/**
 * What a service shows when the share URL is posted there: the deck's own
 * title and description, as its author gave them in the deck, and an image:
 * its cover, or the page the URL names.
 */
const viewerHead = (
  name: string,
  deckUrl: string,
  view: Readonly<{
    description: string | null
    shareUrl: string
    imageUrl: string
  }>,
) => (
  <>
    <link rel="canonical" href={view.shareUrl} />
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content={SERVICE_NAME} />
    <meta property="og:title" content={name} />
    <meta property="og:url" content={view.shareUrl} />
    <meta property="og:image" content={view.imageUrl} />
    <meta name="twitter:card" content="summary_large_image" />
    {view.description && (
      <>
        <meta name="description" content={view.description} />
        <meta property="og:description" content={view.description} />
      </>
    )}
    <link
      rel="alternate"
      type="application/json+oembed"
      href={oembedUrl(deckUrl)}
      title={name}
    />
  </>
)

type ViewerPageData = {
  handle: string
  slug: string
  title: string | null
  description: string | null
  /** The colour of the slide, which both its discs have. */
  colours: SlideColours
  /** The cover, or the page the URL names, for services that preview it. */
  imageUrl: string
  shareUrl: string
  contentUrl: string
  /** What stands in the place of the slides until they are there; null for nothing. */
  firstPicture: FirstPicture | null
  /**
   * Set for slides only their author may open: the frame starts empty and
   * a form posts the one-time token to the slides' own origin, so the
   * token is in no URL. `contentUrl` then names where the slides are.
   */
  launch: Readonly<{ action: string; token: string }> | null
  /** The notice above slides only their author sees; null otherwise. */
  preview: PreviewNotice | null
  /**
   * Set when the viewer is the author's preview of an unsaved article: a
   * band says so, and its form sends the text back to the editing page.
   */
  articlePreview: Readonly<{
    action: string
    body: string
    /** The revision the text was written on; the way back carries it. */
    revision: number | null
  }> | null
  /** A placeholder for decks with no ready slides. */
  coverFace: Readonly<{ imageUrl: string | null }> | null
  /**
   * Set when the page of the slides on screen may be translated for the
   * reader (F50): public slides, with translation switched on. Null for the
   * author's own views and while TRANSLATION_LIMITS is off.
   */
  translation: Readonly<{
    endpoint: string
    stream?: boolean
    /** What came with the page, so that nothing is asked for or hidden meanwhile. */
    kept?: Readonly<{ title: KeptText | null; description: KeptText | null }>
    /** The same of the slides themselves, for the viewer to hand to them. */
    keptPages?: KeptPages
    /** Whether the page that is opened is among these. */
    opensTranslated?: boolean
    caps: Readonly<{
      maxSentences: number
      maxSentenceChars: number
      maxTotalChars: number
    }>
  }> | null
  /**
   * Set when the viewer is of public slides that run in a frame: the page
   * carries the band for a stored version and the shell the viewer keeps
   * for reading them offline (F37). Null for the author's own views.
   */
  offline: Readonly<{ contentBase: string }> | null
  controls: ViewerAuthorState
  /** Whether the author follows the reader, who is told so only if they may follow back (F21-AC69). */
  followsYou?: boolean
  /** The author's own page for these slides, for the author alone. */
  editPath: string | null
  author: Readonly<{ name: string | null; avatarUrl: string | null }>
  listsVersion: string | null
  listCaps?: ReceiveCaps
  /** Whether readers have the covers of those lists in their language. */
  translatedCovers?: boolean
  /** What is kept of the names of gatherings on the page in its reader's language. */
  words?: KeptWords
  /** The deck's related links, in the order they were added. */
  links: readonly ViewerLink[]
  /** The events the slides were presented at, in the order they were added. */
  events: readonly ViewerEvent[]
  /** The article under the slides, as this reader may see it; null for none. */
  article: ViewerArticle | null
  /** The login of whoever the page is made for; null for a guest. */
  reader: string | null
  /** What this reader noted on the slides, in the order of the pages. */
  notes: readonly ViewerNote[]
}

/**
 * The first page of the slides until they are there (F03-AC290), over their frame and
 * under the cover that a list was left by. Slides that are held back until they are
 * translated are never seen in their own words first.
 */
const firstPictureFace = (picture: FirstPicture | null, hold: '' | undefined) =>
  picture &&
  hold === undefined && (
    <img
      class="first-picture"
      // Before src, or Chromium loads it for the copy that the router keeps of the page.
      loading={picture.loading}
      src={picture.src}
      alt=""
      fetchpriority={picture.loading === 'eager' ? 'high' : undefined}
    />
  )

/** What the frame of the slides says of their translation. */
function frameMarks({ translation }: ViewerPageData, name: string, lang: Lang) {
  const hold = holdMark(translation, name, lang)
  return {
    'data-translation-hold': translation?.stream ? undefined : hold,
    'data-translation-turned': translation?.stream ? '' : undefined,
    [WORDS_KEPT]: translation?.opensTranslated ? '' : undefined,
  }
}

function viewerStage(view: ViewerPageData, name: string, lang: Lang) {
  const { handle, launch } = view
  const marks = frameMarks(view, name, lang)
  return (
    <div class="stage">
      {view.offline && !view.coverFace ? storedBandSlot(lang) : ''}
      {view.coverFace ? (
        <DeckCover name={name} coverUrl={view.coverFace.imageUrl} />
      ) : (
        ''
      )}
      {view.coverFace ? (
        ''
      ) : (
        <>
          {firstPictureFace(view.firstPicture, marks['data-translation-hold'])}
          <iframe
            id="deck"
            data-viewer-page-source=""
            data-share={`/@${handle}/${view.slug}`}
            name={launch ? 'deck-frame' : undefined}
            data-origin={launch ? new URL(view.contentUrl).origin : undefined}
            {...marks}
            src={launch ? undefined : view.contentUrl}
            title={name}
            sandbox="allow-scripts allow-same-origin"
            allow="fullscreen"
            referrerpolicy="no-referrer"
          ></iframe>
          <ViewerDeckFrame __instanceId="ViewerDeckFrame_viewer" />
          <button
            type="button"
            class="fullscreen-exit"
            data-viewer-fullscreen-exit=""
            hidden
          >
            {text[lang].exitFullscreen}
          </button>
        </>
      )}
      {view.offline && !view.coverFace && !launch ? (
        <div
          hidden
          {...{
            [VIEWER_ATTRIBUTE.contentBase]: view.offline.contentBase,
            [VIEWER_ATTRIBUTE.shell]: String(
              offlineShell(
                {
                  title: name,
                  contentOrigin: new URL(view.contentUrl).origin,
                  contentBase: view.offline.contentBase,
                },
                lang,
              ),
            ),
          }}
        >
          <ViewerOffline __instanceId="ViewerOffline_public" />
        </div>
      ) : (
        ''
      )}
      {launch ? (
        <form
          method="post"
          action={launch.action}
          target="deck-frame"
          rel="noreferrer"
          data-owner-launch=""
          hidden
        >
          <input type="hidden" name="token" value={launch.token} />
        </form>
      ) : (
        ''
      )}
    </div>
  )
}

/** The "+" on the face of the author, for a reader who may follow them. */
function followControl(
  { controls, followsYou }: Pick<ViewerPageData, 'controls' | 'followsYou'>,
  handle: string,
  slide: string,
  lang: Lang,
) {
  if (controls === 'none') return null
  if (controls === 'signed-out') return signedOutFollowLink(handle, slide, lang)
  return (
    <ViewerFollow
      __instanceId="ViewerFollow_viewer"
      state={controls}
      handle={handle}
      slide={slide}
      followsYou={Boolean(followsYou)}
      {...viewerFollowLabels(handle, lang)}
    />
  )
}

function muteControl(
  controls: ViewerAuthorState,
  handle: string,
  slide: string,
  lang: Lang,
) {
  if (controls === 'none') return null
  if (controls === 'signed-out') return signedOutMuteLink(handle, slide, lang)
  return (
    <ViewerMute
      __instanceId="ViewerMute_viewer"
      state={controls}
      handle={handle}
      slide={slide}
      {...viewerMuteLabels(handle, lang)}
    />
  )
}

function stickyFeedback(
  publicDeck: boolean,
  controls: ViewerPageData['controls'],
  slide: string,
  lang: Lang,
) {
  if (!publicDeck) return ''
  if (controls !== 'signed-out')
    return <NoteUndoToast __instanceId="NoteUndoToast_public" lang={lang} />
  return loginPrompt('sticky', slide, lang)
}

/** The row of pages right under the slides. */
function pageNavRow(
  view: ViewerPageData,
  actions: ViewerActionsView,
  lang: Lang,
  mark: ReturnType<typeof translationMark>,
) {
  if (view.coverFace) return ''
  return (
    <div class="viewer-nav" data-viewer-page-nav="">
      <ViewerPageNav
        __instanceId="ViewerPageNav_viewer"
        {...pageNavText[lang]}
      />
      {viewerScreens(actions, lang, mark)}
    </div>
  )
}

/** What translates the slides, and says so in the row of their pages (F50-AC277). */
function translationMark(
  view: ViewerPageData,
  name: string,
  lang: Lang,
  publicDeck: boolean,
  /** Whether a name on the page is not the one that it has itself (F50-AC314). */
  hasNames: boolean,
) {
  const hasPages = hasTranslatedPage(view.article?.html ?? '')
  if (view.coverFace || !view.translation) return ''
  const { endpoint, stream, caps } = view.translation
  return (
    <ViewerTranslation
      __instanceId="ViewerTranslation_viewer"
      endpoint={endpoint}
      stream={stream || undefined}
      version={view.listsVersion ?? undefined}
      target={lang}
      maxSentences={caps.maxSentences}
      maxSentenceChars={caps.maxSentenceChars}
      maxTotalChars={caps.maxTotalChars}
      notice={text[lang].translationNotice}
      pending={text[lang].translationPending}
      expected={holdMark(view.translation, name, lang) === ''}
      shown={
        comesTranslated(view.translation.kept) ||
        hasNames ||
        hasPages ||
        undefined
      }
      candidates={noticeCandidates(view, lang, publicDeck)}
      label={text[lang].translationLabel}
    />
  )
}

/**
 * What each vertical-reading frame of an author-only version needs to open
 * itself: the route that issues its launch token, the version, and the
 * launch address. Null for a public viewer.
 */
function previewLaunchOf(view: ViewerPageData) {
  const { launch, listsVersion } = view
  if (!launch || !listsVersion) return undefined
  return {
    mintPath: routeOf('POST /api/slides/:deck/preview-launch', {
      params: { deck: view.slug },
    }),
    deploymentId: listsVersion,
    action: launch.action,
  }
}

function previewNotices(
  view: ViewerPageData,
  lang: Lang,
  previewLaunch: ReturnType<typeof previewLaunchOf>,
) {
  return (
    <>
      {view.preview ? authorBand(view.preview, lang) : ''}
      {view.articlePreview ? articlePreviewBand(view.articlePreview, lang) : ''}
      {view.launch ? (
        <OwnerPreview
          __instanceId="OwnerPreview_viewer"
          unsupported={text[lang].previewUnavailable}
          expired={
            view.articlePreview
              ? text[lang].articlePreviewExpired
              : text[lang].previewExpired
          }
          renewal={view.articlePreview ? previewLaunch : undefined}
        />
      ) : (
        ''
      )}
    </>
  )
}

function viewerLists(view: ViewerPageData, lang: Lang, publicDeck: boolean) {
  if (!view.listsVersion) return null
  const params: Record<string, string> = { version: view.listsVersion, lang }
  if (view.preview || view.articlePreview) params.preview = '1'
  const caps = publicDeck ? view.listCaps : undefined
  if (caps) params.translate = '1'
  const url = routeOf('GET /api/viewer-lists/:handle/:slug', {
    params: { handle: view.handle, slug: view.slug },
    query: params,
  })
  return (
    <>
      <ViewerLists __instanceId="ViewerLists_public" url={url} />
      {caps && <ListTitleTranslation target={lang} {...caps} />}
    </>
  )
}

const viewerHeading = (view: ViewerPageData, name: string, lang: Lang) => {
  const kept =
    view.coverFace || view.title === null ? null : view.translation?.kept?.title
  return (
    <div class="viewer-title" id={SLIDE_TITLE}>
      <h1
        data-original={kept?.kind === 'translated' ? name : undefined}
        data-translatable={!kept && asksForTitle(view, lang) ? '' : undefined}
      >
        {kept?.kind === 'translated' ? kept.text : name}
      </h1>
    </div>
  )
}

/** What is read under the title: what it is about, where to go on, the article. */
const viewerWords = (
  view: ViewerPageData,
  links: readonly LinkRow[],
  lang: Lang,
  publicDeck: boolean,
) => {
  const kept = view.coverFace ? null : view.translation?.kept?.description
  return (
    <>
      {view.description && (
        <p
          class="viewer-description"
          data-original={
            kept?.kind === 'translated' ? view.description : undefined
          }
          data-translatable={
            !kept && asksForDescription(view, lang) ? '' : undefined
          }
        >
          {kept?.kind === 'translated' ? kept.text : view.description}
        </p>
      )}
      {viewerLinksFrame(links, lang)}
      {view.links.some((link) => xPostId(link.href)) && (
        <ViewerPostFrames __instanceId="ViewerPostFrames_viewer" />
      )}
      {viewerArticleFrame(view, lang, publicDeck)}
    </>
  )
}

/**
 * The trusted viewer of a public deck. The deck runs in a cross-origin
 * iframe sandboxed without top navigation, popups, downloads, or forms.
 */
export function viewerPage(context: Context, view: ViewerPageData, lang: Lang) {
  const keptPages = view.translation?.keptPages
  const name = view.title ?? view.slug
  const slide = new URL(view.shareUrl).pathname
  const { handle, controls, shareUrl, editPath } = view
  const { event, links } = eventAndLinks(view.links, view.events, view.words)
  const rows = links.map((link) => linkRowOf(link, view.words))
  const hasNames =
    event?.original !== undefined ||
    rows.some((row) => row.original ?? row.underOriginal)
  // The slides as a whole: what is copied and posted until a page is told,
  // and what another site embeds.
  const deckUrl = new URL(`/@${handle}/${view.slug}`, shareUrl).href
  const { launch } = view
  const previewLaunch = previewLaunchOf(view)
  const publicDeck = !view.preview && !view.articlePreview && launch === null
  const edit = viewerEditLink(editPath, lang)
  const actions: ViewerActionsView = {
    handle,
    title: name,
    translation: view.translation
      ? {
          label: text[lang].translationLabel,
          notice: text[lang].translationNotice,
        }
      : undefined,
    translationExpected:
      !view.translation?.stream &&
      holdMark(view.translation, name, lang) === '',
    slide,
    shareUrl: deckUrl,
    // Every viewer is of public slides, which may be embedded.
    embedCode: embedCodeOf(deckUrl, name),
    controls,
    reader: view.reader,
    stickySlug: publicDeck ? view.slug : undefined,
    hasNotes: view.notes.length > 0,
    preview: launch !== null,
    previewLaunch,
  }
  const marks = viewerActions(
    actions,
    lang,
    muteControl(controls, handle, slide, lang),
    edit,
  )
  return servicePage(
    context,
    `${name} - @${handle}`,
    <>
      {previewNotices(view, lang, previewLaunch)}
      {slidePageFrame({
        author: viewerAuthor(
          { ...view.author, handle },
          {
            event: viewerEvent(event, lang),
            follow: !editPath && followControl(view, handle, slide, lang),
            edit: !marks && edit,
            actions: marks,
          },
        ),
        stage: viewerStage(view, name, lang),
        pages: pageNavRow(
          view,
          actions,
          lang,
          translationMark(view, name, lang, publicDeck, hasNames),
        ),
        note: viewerNote(actions, lang),
        head: (
          <>
            {viewerHeading(view, name, lang)}
            {viewerNotes(actions, view.notes, lang)}
          </>
        ),
        hasNotes: view.notes.length > 0,
        canPutAway: true,
        words: viewerWords(view, rows, lang, publicDeck),
        lists: (
          <>
            {viewerLists(view, lang, publicDeck)}
            <div data-reader-lists="cites"></div>
            <div data-reader-lists="cited-by"></div>
            <div class="posters" data-reader-lists="same-event"></div>
            <div class="posters" data-reader-lists="same-community"></div>
            {keptPages && Object.keys(keptPages).length > 0 && (
              <script type="application/json" data-kept-translations="">
                {raw(JSON.stringify(keptPages))}
              </script>
            )}
          </>
        ),
      })}
      {stickyFeedback(publicDeck, controls, slide, lang)}
      {controls === 'signed-out' && loginPrompt('follow', slide, lang)}
      {controls === 'signed-out' && launch === null && (
        <>
          {loginPrompt('mute', slide, lang)}
          {loginPrompt('report', slide, lang)}
        </>
      )}
      {view.links.length > 0 || view.article ? linkCheckPrompt(lang) : ''}
    </>,
    'wide',
    {
      pageClass: 'viewer',
      colours: view.colours,
      upload: 'none',
      opened: 'slide',
      // An author who looks at slides ahead has all of the page in its own words.
      translatedCovers: publicDeck ? view.translatedCovers : undefined,
      hasWordsSwitch: view.translation !== null && !view.coverFace,
      hasNotes: view.notes.length > 0,
      head: viewerHead(name, deckUrl, view),
    },
  )
}

/** Which kind of share path could not be shown. */
export type UnavailableKind = 'deck' | 'profile'

/**
 * The page for a share path readers cannot open. A deck's page does not say
 * why, and a profile's page reads the same for a handle nobody holds and
 * for an account an operator suspended.
 */
export const unavailablePage = (c: Context, kind: UnavailableKind = 'deck') => {
  const lang = langOf(c)
  const t = text[lang]
  const profile = kind === 'profile'
  return servicePage(
    c,
    profile ? t.profileMissingTitle : t.unavailableTitle,
    deadEnd(
      profile
        ? { title: t.profileMissingHeading, note: t.profileMissingHint }
        : { title: t.unavailableHeading, note: t.unavailableHint },
      lang,
    ),
    'narrow',
  )
}
