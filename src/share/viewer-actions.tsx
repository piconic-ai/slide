/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { html } from 'hono/html'
import type { ViewerAuthorState } from '../follows/pages'
import { moreMenu } from '../site/more-menu'
import { copyLabel } from '../site/copy-row'
import { messages, type Lang } from '../site/i18n'
import { postPrefixes, postUrl } from './share-links'

const text = messages({
  ja: {
    actions: '操作',
    edit: '編集する',
    fullscreen: '全画面',
    share: '共有',
    shareUrl: '共有 URL',
    copyUrl: 'URL をコピー',
    pageUrl: 'いま見ているページの URL',
    copyPageUrl: 'いま見ているページの URL をコピー',
    postX: 'X に投稿',
    postBluesky: 'Bluesky に投稿',
    embedCode: '埋め込みコード',
    copyEmbedCode: '埋め込みコードをコピー',
    otherApps: 'ほかのアプリで共有',
    copied: 'コピーしました',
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
    share: 'Share',
    shareUrl: 'Share link',
    copyUrl: 'Copy link',
    pageUrl: 'Link to this page',
    copyPageUrl: 'Copy link to this page',
    postX: 'Post to X',
    postBluesky: 'Post to Bluesky',
    embedCode: 'Embed code',
    copyEmbedCode: 'Copy embed code',
    otherApps: 'Share with another app',
    copied: 'Copied',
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
  /** The title shown above the actions, which a post starts with. */
  title: string
  /** The share path, such as /@kfly8/good-slide. */
  slide: string
  /** The share URL of the slides as a whole, without a page number. */
  shareUrl: string
  /** The code that embeds the slides in another site; null unless public. */
  embedCode: string | null
  controls: ViewerAuthorState
  /** Slides not yet public: only full screen, with no sharing or reporting. */
  preview?: boolean
  /** The author's own page for these slides; null for everyone else. */
  editPath: string | null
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
        href={'/mutes/new?' + new URLSearchParams({ handle, slide })}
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
      href={'/blocks/new?' + new URLSearchParams({ handle, slide })}
    >
      {text[lang].block}
    </a>
  )
}

/**
 * The share menu: copying the URL of the slides, copying the URL of the
 * page on screen, posting to X or Bluesky, and handing the URL to another
 * app. /share.js keeps the page's URL and the post links on the page the
 * reader is looking at.
 *
 * - The URL of the slides sits in a read-only field that is shown, so that
 *   where the clipboard is refused it can be selected there and copied by
 *   hand. The page's URL has a field too, shown only in that case.
 * - Copying the page's URL stays hidden until the slides tell their page;
 *   slides without the script for it never do.
 * - The post links start on the URL of the slides, which is what a post
 *   gets when the page is not known.
 * - Copying the embed code is offered only for slides that may be embedded:
 *   public ones. Its field, like the page's, shows only when needed.
 * - Sharing with another app stays hidden where the browser cannot do it.
 * - What was copied is said in the pressed button, which keeps its size so
 *   the menu does not move, and in the status line for a screen reader.
 */
const shareMenu = (view: ViewerActionsView, lang: Lang) => {
  const t = text[lang]
  const post = postPrefixes(view.title)
  const copy = html`data-copied="${t.copied}" data-copy-status="share-status"`
  return html`<details class="action-menu share-menu" data-menu>
    <summary class="button-primary" aria-expanded="false">${t.share}</summary>
    <div class="menu-items">
      <input
        class="text-input"
        id="share-url"
        aria-label="${t.shareUrl}"
        readonly
        value="${view.shareUrl}"
      />
      <button type="button" data-copy="share-url" ${copy}>
        ${copyLabel(t.copyUrl, t.copied)}
      </button>
      <input
        class="text-input"
        id="share-page-url"
        aria-label="${t.pageUrl}"
        readonly
        hidden
        value="${view.shareUrl}"
      />
      <button
        type="button"
        data-share-page
        data-copy="share-page-url"
        ${copy}
        hidden
      >
        ${copyLabel(t.copyPageUrl, t.copied)}
      </button>
      <a
        data-share-post="${post.x}"
        href="${postUrl(post.x, view.shareUrl)}"
        target="_blank"
        rel="noopener noreferrer"
        >${t.postX}</a
      >
      <a
        data-share-post="${post.bluesky}"
        href="${postUrl(post.bluesky, view.shareUrl)}"
        target="_blank"
        rel="noopener noreferrer"
        >${t.postBluesky}</a
      >
      ${
        view.embedCode === null
          ? ''
          : html`<input
                class="text-input"
                id="embed-code"
                aria-label="${t.embedCode}"
                readonly
                hidden
                value="${view.embedCode}"
              />
              <button type="button" data-copy="embed-code" ${copy}>
                ${copyLabel(t.copyEmbedCode, t.copied)}
              </button>`
      }
      <button
        type="button"
        data-share-native
        data-share-title="${view.title}"
        hidden
      >
        ${t.otherApps}
      </button>
      <p class="share-status" id="share-status" role="status"></p>
    </div>
  </details>`
}

/**
 * What a reader rarely needs: reporting the slides, muting or blocking their
 * author.
 */
const viewerMoreMenu = (view: ViewerActionsView, lang: Lang, mute: Child) =>
  moreMenu(
    lang,
    <>
      <a
        data-slide-return=""
        data-login-prompt={
          view.controls === 'signed-out' ? 'report' : undefined
        }
        aria-haspopup={view.controls === 'signed-out' ? 'dialog' : undefined}
        href={'/reports/new?slide=' + encodeURIComponent(view.slide)}
      >
        {text[lang].report}
      </a>
      {mute}
      {blockMenuItem(view, lang)}
    </>,
  )

/**
 * The viewer's actions, right of the title: editing for the author alone,
 * then full screen, share, and the rest. Full screen stays hidden where the
 * browser cannot do it.
 */
export const viewerActions = (
  view: ViewerActionsView,
  lang: Lang,
  mute: Child,
) => {
  const t = text[lang]
  return (
    <div class="viewer-actions" role="group" aria-label={t.actions}>
      {view.editPath && (
        <a class="button-secondary" href={view.editPath}>
          {t.edit}
        </a>
      )}
      <button
        type="button"
        class="button-secondary"
        data-fullscreen="deck"
        hidden
      >
        {t.fullscreen}
      </button>
      {!view.preview && (
        <>
          {shareMenu(view, lang)} {viewerMoreMenu(view, lang, mute)}
        </>
      )}
    </div>
  )
}
