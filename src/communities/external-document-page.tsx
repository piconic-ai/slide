/** @jsxImportSource hono/jsx */
import { deckCover } from '../site/deck-card'
import { viewerLinkPage } from '../share/viewer-links-frame'
import { ViewerShareMenu } from '@/components/ViewerShareMenu'
import type { Child } from 'hono/jsx'
import type { Lang } from '../site/i18n'
import { linkCheckPrompt } from '../share/link-check-prompt'
import { xPostFrame } from '../share/x-post-page'
import { xPostId } from '../share/x-post'
import { ViewerPostFrames } from '@/components/ViewerPostFrames'

type DocumentView = {
  description?: string | null
  title: string
  presenter: string
  source: string
  player: { kind: 'native' | 'external'; url: string } | null
  editPath?: string
  disputePath?: string
  shareUrl?: string
  refused?: boolean
  links?: readonly { href: string; label: string; pagePath?: string }[]
  meetings: readonly { href: string; label: string }[]
  cover?: boolean
  previewBand?: Child
  article?: Child
  related: Child
  posts: readonly string[]
}

const outbound = (href: string, label: string) => (
  <a
    class="related-link"
    href={href}
    target="_blank"
    rel="noopener noreferrer nofollow ugc"
    data-link-check=""
    aria-haspopup="dialog"
  >
    {label} ↗
  </a>
)

const fallbackText = {
  ja: {
    refused: 'この資料は埋め込めません。',
    original: 'この資料は配信元でご覧ください。',
  },
  en: {
    refused: 'This document cannot be embedded.',
    original: 'View these slides on the original site.',
  },
}

function disputeMenu(path: string | undefined, lang: Lang) {
  if (!path) return null
  return (
    <details data-menu="">
      <summary aria-label={lang === 'ja' ? 'その他の操作' : 'More actions'}>
        ⋯
      </summary>
      <a href={path}>
        {lang === 'ja'
          ? 'この資料の作者として異議を申し立てる'
          : 'Dispute authorship of this document'}
      </a>
    </details>
  )
}

export function externalDocumentBody(view: DocumentView, lang: Lang) {
  const original = lang === 'ja' ? '配信元で開く' : 'Open original'
  return (
    <>
      {view.previewBand}
      <div class="viewer-layout" data-side="true">
        <div class="stage">
          {view.cover ? (
            deckCover(view.title, null)
          ) : view.player ? (
            <iframe
              src={view.player.url}
              title={view.title}
              sandbox={
                view.player.kind === 'external'
                  ? 'allow-scripts allow-same-origin allow-presentation'
                  : undefined
              }
              allow="fullscreen"
              referrerpolicy="no-referrer"
            />
          ) : (
            <div class="source-fallback">
              <p>{fallbackText[lang][view.refused ? 'refused' : 'original']}</p>
              {outbound(view.source, original)}
            </div>
          )}
        </div>
        <div class="viewer-head">
          <div class="viewer-title">
            <h1>{view.title}</h1>
          </div>
          {view.shareUrl && (
            <div class="viewer-actions">
              {view.editPath && (
                <a class="button-secondary" href={view.editPath}>
                  {lang === 'ja' ? '編集する' : 'Edit'}
                </a>
              )}
              <ViewerShareMenu
                __instanceId="ViewerShareMenu_external"
                title={view.title}
                url={view.shareUrl}
                embedCode={null}
                lang={lang}
              />
              {disputeMenu(view.disputePath, lang)}
            </div>
          )}
        </div>
        <aside class="viewer-side">
          {view.description && (
            <p class="viewer-description">{view.description}</p>
          )}
          {view.presenter && <p class="viewer-author">{view.presenter}</p>}
          <section class="related-links">
            <h2>{lang === 'ja' ? '関連リンク' : 'Related links'}</h2>
            <ul>
              {view.links?.map((link) => (
                <li>
                  {outbound(link.href, link.label)}
                  {viewerLinkPage(link.pagePath, lang)}
                </li>
              ))}
              {view.meetings.map((link) => (
                <li>
                  <a class="related-link" href={link.href}>
                    {link.label}
                  </a>
                </li>
              ))}
              {view.posts.map((post) => (
                <li>
                  {xPostFrame(post, lang)}
                  {outbound(
                    post,
                    lang === 'ja' ? '発表者の投稿' : 'Presenter’s post',
                  )}
                </li>
              ))}
              {view.player && <li>{outbound(view.source, original)}</li>}
            </ul>
          </section>
          {view.posts.some((post) => xPostId(post)) && (
            <ViewerPostFrames __instanceId="ViewerPostFrames_external" />
          )}
        </aside>
        {view.article}
      </div>
      {view.related}
      {linkCheckPrompt(lang)}
    </>
  )
}
