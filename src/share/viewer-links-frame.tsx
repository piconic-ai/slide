/** @jsxImportSource hono/jsx */
import { LinkIcon } from '@/components/LinkIcon'
import { XPostFrame } from '@/components/XPostFrame'
import { kindNames } from '../links/link-parts'
import { messages, type Lang } from '../site/i18n'
import type { LinkRow } from './link-row'

const text = messages({
  ja: { label: '関連リンク', page: 'このリンクを添えたスライド' },
  en: { label: 'Related links', page: 'Slides with this link' },
})

/**
 * One link: its sign, its title, and under that the site or the community, with the
 * way to the slides that carry the same link.
 */
function linkRow(link: LinkRow, lang: Lang, isNewTab: boolean) {
  const { kind, href, title, original, under, underOriginal } = link
  const site = link.to === 'site' ? link : null
  const away = site && {
    ...(isNewTab && { target: '_blank' }),
    rel: isNewTab
      ? 'noopener noreferrer nofollow ugc'
      : 'noopener nofollow ugc',
    'data-link-check': '',
    'aria-haspopup': 'dialog' as const,
  }
  return (
    <li>
      {site?.post && <XPostFrame postId={site.post} lang={lang} />}
      <a class="related-link" href={href} {...away}>
        <LinkIcon kind={kind} />
        {kind !== 'other' && (
          <span class="visually-hidden">{kindNames[lang][kind]} </span>
        )}
        <span class="related-link-title" data-own-words={original}>
          {title}
        </span>
      </a>
      {under && (
        <p class="related-link-under" data-own-words={underOriginal}>
          {under}
        </p>
      )}
      {site?.pagePath && (
        <p class="related-link-more">
          <a class="related-link-page" href={site.pagePath}>
            {text[lang].page}
          </a>
        </p>
      )}
    </li>
  )
}

/** The links under the slides, one under another and all in one form (F27-AC93, F27-AC94). */
export const viewerLinksFrame = (
  links: readonly LinkRow[],
  lang: Lang,
  /** The page of slides on another site keeps itself open. */
  isNewTab = false,
) =>
  links.length === 0 ? (
    ''
  ) : (
    <section
      class="related-links"
      aria-label={text[lang].label}
      data-viewer-frame="links"
    >
      <ul>{links.map((link) => linkRow(link, lang, isNewTab))}</ul>
    </section>
  )
