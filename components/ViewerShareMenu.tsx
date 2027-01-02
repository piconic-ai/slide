'use client'

import { createSignal, onMount, onCleanup } from '@barefootjs/client'
import { watchSharePage } from '../src/share/viewer-share-page-client'
import { postPrefixes, postUrl } from '../src/share/share-links'
import { SHARE_MARK } from '../src/share/slide-marks'
import {
  viewerClipboard,
  type ShareField,
} from '../src/share/viewer-copy-client'
import { viewerShareText } from '../src/share/viewer-share-text'
import type { Lang } from '../src/site/i18n'

interface ViewerShareMenuProps {
  title: string
  url: string
  embedCode: string | null
  lang: Lang
}

/** The ordinary links and inputs are available before the menu hydrates. */
export function ViewerShareMenu(props: ViewerShareMenuProps) {
  const t = viewerShareText[props.lang]
  const post = postPrefixes(props.title)
  const [done, setDone] = createSignal<Partial<Record<ShareField, boolean>>>({})
  const [announced, setAnnounced] = createSignal(false)
  const [native, setNative] = createSignal(false)
  const [pageUrl, setPageUrl] = createSignal<string | null>(null)
  let stopPages: (() => void) | undefined
  let root: HTMLElement | undefined
  const clipboard = viewerClipboard(
    (field, value) => setDone((previous) => ({ ...previous, [field]: value })),
    setAnnounced,
  )
  const input = (field: ShareField) =>
    root?.querySelector<HTMLInputElement>('#' + field)
  function copy(field: ShareField) {
    const element = input(field)
    if (element) void clipboard.copy(field, element)
  }
  function share() {
    void navigator
      .share({ title: props.title, url: pageUrl() ?? props.url })
      .catch(() => {})
  }
  onMount(() => {
    if (root) stopPages = watchSharePage(root, props.url, setPageUrl)
    setNative(typeof navigator.share === 'function')
    window.addEventListener('pagehide', clipboard.reset)
  })
  onCleanup(() => {
    stopPages?.()
    window.removeEventListener('pagehide', clipboard.reset)
    clipboard.reset()
  })

  return (
    <details
      className="action-menu share-menu"
      data-menu=""
      data-viewer-share-menu=""
      ref={(element: HTMLElement) => {
        root = element
      }}
    >
      <summary className="button-primary share-trigger">
        <svg className="share-mark" viewBox="0 0 28 28" aria-hidden="true">
          <path d={SHARE_MARK} />
        </svg>
        <span>{t.share}</span>
      </summary>
      <div className="menu-items">
        <input
          className="text-input"
          id="share-url"
          aria-label={t.shareUrl}
          readonly
          value={props.url}
        />
        <button
          type="button"
          data-viewer-copy="share-url"
          data-copied-now={done()['share-url'] ? '' : undefined}
          onClick={() => copy('share-url')}
        >
          <span className="copy-label">
            <span className="copy-idle">{t.copyUrl}</span>
            <span className="copy-done">{t.copied}</span>
          </span>
        </button>
        <input
          className="text-input"
          id="viewer-page-url"
          aria-label={t.pageUrl}
          readonly
          hidden
          value={pageUrl() ?? props.url}
        />
        <button
          type="button"
          data-share-page=""
          data-viewer-copy="viewer-page-url"
          data-copied-now={done()['viewer-page-url'] ? '' : undefined}
          hidden={pageUrl() === null}
          onClick={() => copy('viewer-page-url')}
        >
          <span className="copy-label">
            <span className="copy-idle">{t.copyPageUrl}</span>
            <span className="copy-done">{t.copied}</span>
          </span>
        </button>
        <a
          data-share-post={post.x}
          href={postUrl(post.x, pageUrl() ?? props.url)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.postX}
        </a>
        <a
          data-share-post={post.bluesky}
          href={postUrl(post.bluesky, pageUrl() ?? props.url)}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t.postBluesky}
        </a>
        {props.embedCode !== null && (
          <>
            <input
              className="text-input"
              id="embed-code"
              aria-label={t.embedCode}
              readonly
              hidden
              value={props.embedCode ?? ''}
            />
            <button
              type="button"
              data-viewer-copy="embed-code"
              data-copied-now={done()['embed-code'] ? '' : undefined}
              onClick={() => copy('embed-code')}
            >
              <span className="copy-label">
                <span className="copy-idle">{t.copyEmbedCode}</span>
                <span className="copy-done">{t.copied}</span>
              </span>
            </button>
          </>
        )}
        <button
          type="button"
          data-viewer-native-share=""
          hidden={!native()}
          onClick={share}
        >
          {t.otherApps}
        </button>
        <p className="share-status" id="share-status" role="status">
          {announced() ? t.copied : ''}
        </p>
      </div>
    </details>
  )
}
