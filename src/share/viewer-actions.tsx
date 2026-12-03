/** @jsxImportSource hono/jsx */
import { html } from 'hono/html'
import type { ViewerAuthorState } from '../follows/pages'
import { moreMenu } from '../site/more-menu'
import { ViewerFullscreen } from '@/components/ViewerFullscreen'
import { ViewerShareMenu } from '@/components/ViewerShareMenu'
import { messages, type Lang } from '../site/i18n'
import { loginPrompt, loginPromptTrigger } from '../site/login-prompt'

const text = messages({
  ja: {
    actions: '操作',
    edit: '編集する',
    fullscreen: '全画面',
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

function muteMenuItem(view: ViewerActionsView, lang: Lang) {
  if (view.controls === 'none') return ''
  const t = text[lang]
  const { handle, slide } = view
  if (view.controls === 'signed-out')
    return html`<div class="mute-item">
      <a
        data-slide-return
        ${loginPromptTrigger('mute')}
        href="/mutes/new?${new URLSearchParams({ handle, slide })}"
        title="${t.muteEffect}"
        >${t.mute}</a
      >
    </div>`
  const muted = view.controls === 'muted'
  const muteHref = `/mutes/new?${new URLSearchParams({ handle, slide })}`
  const releaseHref = '/settings#mutes'
  const releaseName = t.releaseMute(handle)
  return html`<div class="mute-item">
    <span data-mute-status ${muted ? '' : 'hidden'}>${t.muted}</span>
    <a
      data-slide-return
      data-mute-handle="${handle}"
      data-muted="${String(muted)}"
      data-mute-href="${muteHref}"
      data-release-href="${releaseHref}"
      data-mute-label="${t.mute}"
      data-mute-effect="${t.muteEffect}"
      data-release-label="${t.release}"
      data-release-name="${releaseName}"
      href="${muted ? releaseHref : muteHref}"
      title="${muted ? releaseName : t.muteEffect}"
      aria-label="${muted ? releaseName : t.mute}"
      >${muted ? t.release : t.mute}</a
    >
  </div>`
}

/**
 * Blocking the author, through the page that asks first. Only a signed-in,
 * active reader of someone else's slides has it.
 */
function blockMenuItem(view: ViewerActionsView, lang: Lang) {
  if (view.controls === 'none' || view.controls === 'signed-out') return ''
  const { handle, slide } = view
  return html`<a
    data-slide-return
    href="/blocks/new?${new URLSearchParams({ handle, slide })}"
    >${text[lang].block}</a
  >`
}

/**
 * What a reader rarely needs: reporting the slides, muting or blocking their
 * author.
 */
const viewerMoreMenu = (view: ViewerActionsView, lang: Lang) =>
  moreMenu(
    lang,
    html`<a
        data-slide-return
        ${view.controls === 'signed-out' ? loginPromptTrigger('report') : ''}
        href="/reports/new?slide=${encodeURIComponent(view.slide)}"
        >${text[lang].report}</a
      >
      ${muteMenuItem(view, lang)} ${blockMenuItem(view, lang)}`,
  )

/**
 * The viewer's actions, right of the title: editing for the author alone,
 * then full screen, share, and the rest. Full screen stays hidden where the
 * browser cannot do it.
 */
export const viewerActions = (view: ViewerActionsView, lang: Lang) => {
  const t = text[lang]
  return (
    <div class="viewer-actions" role="group" aria-label={t.actions}>
      {view.editPath && (
        <a class="button-secondary" href={view.editPath}>
          {t.edit}
        </a>
      )}
      <ViewerFullscreen
        __instanceId="ViewerFullscreen_viewer"
        label={t.fullscreen}
      />
      {!view.preview && (
        <>
          <ViewerShareMenu
            __instanceId="ViewerShareMenu_viewer"
            title={view.title}
            url={view.shareUrl}
            embedCode={view.embedCode}
            lang={lang}
          />
          {viewerMoreMenu(view, lang)}
        </>
      )}
      {view.controls === 'signed-out' && !view.preview && (
        <>
          {loginPrompt('mute', view.slide, lang)}
          {loginPrompt('report', view.slide, lang)}
        </>
      )}
    </div>
  )
}
