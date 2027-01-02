/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import type { ViewerAuthorState } from '../follows/pages'
import { MoreMenu } from '@/components/MoreMenu'
import { NotesAway } from '@/components/NotesAway'
import { NotesTabs } from '@/components/NotesTabs'
import { StickyMark } from '@/components/StickyMark'
import { PageTooltip } from '@/components/ui/tooltip/server'
import { ViewerFullscreen } from '@/components/ViewerFullscreen'
import { ViewerReading } from '@/components/ViewerReading'
import { ViewerNotes } from '@/components/ViewerNotes'
import { ViewerStickyNote } from '@/components/ViewerStickyNote'
import type { ViewerNote } from '../sticky-notes/viewer-list'
import { reportedPage, stickyLoginHref } from '../sticky-notes/viewer-note'
import { stickyText } from '../sticky-notes/viewer-text'
import { ViewerShareMenu } from '@/components/ViewerShareMenu'
import { messages, type Lang } from '../site/i18n'
import { routeOf } from '@/zero/shared'

import { pageNavText } from './page-nav-text'

const text = messages({
  ja: {
    actions: '操作',
    edit: '編集する',
    fullscreen: '全画面',
    menu: 'メニュー',
    translationOriginal: '原文を表示',
    menuVertical: '縦読み表示に切り替える',
    pagingShow: 'ページングを表示する',
    pagingHide: 'ページングを隠す',
    previous: pageNavText.ja.previousLabel,
    next: pageNavText.ja.nextLabel,
    reading: '縦読み',
    readingPage: '{n} ページ目',
    readingBack: 'ビューアーに戻る',
    report: '通報する',
    mute: 'この作者をミュート',
    muted: 'ミュート中',
    muteEffect: 'この作者のスライドが、あなたに表示される一覧から外れます',
    release: '解除',
    releaseMute: (handle: string) => `@${handle} のミュートを解除`,
    block: 'この作者をブロック',
  },
  en: {
    actions: 'Actions',
    edit: 'Edit',
    fullscreen: 'Full screen',
    menu: 'Menu',
    translationOriginal: 'Show original',
    menuVertical: 'Switch to vertical reading',
    pagingShow: 'Show paging',
    pagingHide: 'Hide paging',
    previous: pageNavText.en.previousLabel,
    next: pageNavText.en.nextLabel,
    // Provisional English labels pending F49 decision G.
    reading: 'Vertical reading',
    readingPage: 'Page {n}',
    readingBack: 'Back to the viewer',
    report: 'Report',
    mute: 'Mute this author',
    muted: 'Muted',
    muteEffect: 'This author’s slides will disappear from your lists.',
    release: 'Unmute',
    releaseMute: (handle: string) => `Unmute @${handle}`,
    block: 'Block this author',
  },
})

/** What the viewer's actions need to know about the slides shown. */
export type ViewerActionsView = Readonly<{
  handle: string
  translation?: { label: string; notice: string }
  translationExpected: boolean
  /** The title shown above the actions, which a post starts with. */
  title: string
  /** The share path, such as /@kfly8/good-slide. */
  slide: string
  /** The share URL of the slides as a whole, without a page number. */
  shareUrl: string
  /** The code that embeds the slides in another site; null unless public. */
  embedCode: string | null
  stickySlug?: string | undefined
  /** Whom the page is made for; null for a guest. */
  reader: string | null
  /** Whether the reader has notes on them. */
  hasNotes?: boolean
  controls: ViewerAuthorState
  previewLaunch?: import('./reading-launch-client').ReadingPreviewLaunch
  /** Slides not yet public have no sharing or reporting. */
  preview?: boolean
}>

export function viewerMuteLabels(handle: string, lang: Lang) {
  const t = text[lang]
  return {
    label: t.mute,
    status: t.muted,
    release: t.release,
    releaseName: t.releaseMute(handle),
    hint: t.muteEffect,
  }
}

export function signedOutMuteLink(handle: string, slide: string, lang: Lang) {
  const t = text[lang]
  return (
    <div class="mute-item">
      <a
        data-slide-return=""
        data-login-prompt="mute"
        aria-haspopup="dialog"
        href={routeOf('GET /mutes/new', { query: { handle, slide } })}
        title={t.muteEffect}
      >
        {t.mute}
      </a>
    </div>
  )
}

/**
 * Blocking the author, through the page that asks first. Only a signed-in,
 * active reader of someone else's slides has it.
 */
function blockMenuItem(view: ViewerActionsView, lang: Lang) {
  if (view.controls === 'none' || view.controls === 'signed-out') return ''
  const { handle, slide } = view
  return (
    <a
      data-slide-return=""
      href={routeOf('GET /blocks/new', { query: { handle, slide } })}
    >
      {text[lang].block}
    </a>
  )
}

/**
 * The author's way to the editing page, and what a reader rarely needs: putting their
 * notes away, reporting the slides, muting or blocking their author.
 */
const viewerMoreMenu = (
  view: ViewerActionsView,
  lang: Lang,
  mute: Child,
  edit: Child,
) => (
  <MoreMenu lang={lang}>
    {edit}
    {view.stickySlug && view.controls !== 'signed-out' && (
      <NotesAway
        __instanceId="NotesAway_viewer"
        lang={lang}
        hasNotes={view.hasNotes ?? false}
      />
    )}
    <a
      data-slide-return=""
      data-login-prompt={view.controls === 'signed-out' ? 'report' : undefined}
      aria-haspopup={view.controls === 'signed-out' ? 'dialog' : undefined}
      href={routeOf('GET /reports/new', { query: { slide: view.slide } })}
    >
      {text[lang].report}
    </a>
    {mute}
    {blockMenuItem(view, lang)}
  </MoreMenu>
)

/**
 * The way to the editing page, for the author alone: the first line of the menu, or a
 * button where slides are not public yet and there is no menu (F03-AC282).
 */
export const viewerEditLink = (editPath: string | null, lang: Lang) =>
  editPath && (
    <a class="viewer-edit" href={editPath}>
      {text[lang].edit}
    </a>
  )

/**
 * How else to look at the slides, at the end of the row of pages: in their own words
 * where they are translated, and full screen, or on a phone one page under another. Which
 * of these two shows is chosen in CSS, and full screen stays hidden where the browser
 * cannot do it.
 */
export const viewerScreens = (
  view: ViewerActionsView,
  lang: Lang,
  mark?: Child,
) => {
  const t = text[lang]
  return (
    <div class="viewer-screens">
      {mark}
      <ViewerFullscreen
        __instanceId="ViewerFullscreen_viewer"
        label={t.fullscreen}
      />
      <ViewerReading
        {...(view.previewLaunch && { previewLaunch: view.previewLaunch })}
        __instanceId="ViewerReading_viewer"
        label={t.reading}
        fullscreenLabel={t.fullscreen}
        menuLabel={t.menu}
        originalLabel={t.translationOriginal}
        translation={view.translation}
        translationExpected={view.translationExpected}
        menuBackLabel={t.readingBack}
        menuVerticalLabel={t.menuVertical}
        pagingShowLabel={t.pagingShow}
        pagingHideLabel={t.pagingHide}
        previousLabel={t.previous}
        nextLabel={t.next}
        pageTitle={t.readingPage}
        backLabel={t.readingBack}
        title={view.title}
      />
      {/* For a moment at the edges of the window (window-edges-client.ts). */}
      <span class="window-edges" aria-hidden="true" hidden>
        <i></i>
        <i></i>
        <i></i>
        <i></i>
      </span>
    </div>
  )
}

/**
 * What is done with the slides, on the disc of their author: share, and the rest
 * (F03-AC271). Slides that are not public yet have none of it.
 */
export const viewerActions = (
  view: ViewerActionsView,
  lang: Lang,
  mute: Child,
  edit: Child = null,
) =>
  !view.preview && (
    <div class="viewer-actions" role="group" aria-label={text[lang].actions}>
      <ViewerShareMenu
        __instanceId="ViewerShareMenu_viewer"
        title={view.title}
        url={view.shareUrl}
        embedCode={view.embedCode}
        lang={lang}
      />
      {viewerMoreMenu(view, lang, mute, edit)}
    </div>
  )

/** What a signed-in reader noted on the slides: beside them, or on a tab under the title. */
export function viewerNotes(
  view: ViewerActionsView,
  notes: readonly ViewerNote[],
  lang: Lang,
) {
  if (view.preview || !view.stickySlug || view.controls === 'signed-out')
    return null
  const { handle, stickySlug: slug } = view
  return (
    <>
      <NotesTabs
        __instanceId="NotesTabs_viewer"
        lang={lang}
        hasNotes={notes.length > 0}
      />
      <ViewerNotes
        __instanceId="ViewerNotes_viewer"
        lang={lang}
        title={view.title}
        slide={new URL(view.shareUrl).pathname}
        page={reportedPage(view.slide)}
        first={[...notes]}
        canPutAway={true}
        endpoint={routeOf('GET /api/sticky-notes/:handle/:slug', {
          params: { handle, slug },
        })}
      />
    </>
  )
}

/** A note on the page, on the disc of the reader. */
export const viewerNote = (view: ViewerActionsView, lang: Lang) =>
  !view.preview &&
  view.stickySlug && (
    <div class="viewer-note">
      {view.reader === null ? (
        <a
          class="button-secondary sticky-trigger"
          aria-haspopup="dialog"
          data-slide-return=""
          data-login-prompt="sticky"
          href={stickyLoginHref(view.slide)}
        >
          <StickyMark />
          <span class="visually-hidden">{stickyText[lang].label}</span>
          <PageTooltip words={stickyText[lang].toStick} />
        </a>
      ) : (
        <ViewerStickyNote
          __instanceId="ViewerStickyNote_viewer"
          lang={lang}
          slide={view.slide}
          reader={view.reader}
          endpoint={routeOf('GET /api/sticky-notes/:handle/:slug', {
            params: { handle: view.handle, slug: view.stickySlug },
          })}
        />
      )}
    </div>
  )
