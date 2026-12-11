/** @jsxImportSource hono/jsx */
import { CommunityLogo } from '@/components/CommunityLogo'
import type { EventCommunityView } from '../communities/community'
import { logoInput } from '../communities/logo'
import { xPostId } from './x-post'
import { XPostFrame } from '@/components/XPostFrame'
import { linkLabelOf, siteNameOf } from '../links/link'
import { LinkIcon } from '@/components/LinkIcon'
import { kindNames } from '../links/link-parts'
import { messages, type Lang } from '../site/i18n'
import type { ViewerLink } from './viewer-parts-store'

const text = messages({
  ja: { heading: '関連リンク', page: 'このリンクを添えたスライド' },
  en: { heading: 'Related links', page: 'Slides with this link' },
})

export const viewerLinkPage = (path: string | undefined, lang: Lang) =>
  path && (
    <a class="related-link-page" href={path}>
      {text[lang].page}
    </a>
  )

function linkChip(link: ViewerLink, lang: Lang) {
  const postId = xPostId(link.href)
  return (
    <li>
      {postId !== null && <XPostFrame postId={postId} lang={lang} />}
      <a
        class="related-link"
        href={link.href}
        rel="noopener nofollow ugc"
        data-link-check=""
        aria-haspopup="dialog"
        title={linkLabelOf(link)}
      >
        <LinkIcon kind={link.kind} />
        <span class="related-link-kind">{kindNames[lang][link.kind]}</span>
        <span class="related-link-title">{linkLabelOf(link)}</span>
        {link.title !== null && (
          <span class="related-link-site">{siteNameOf(link.href)}</span>
        )}
      </a>
      {viewerLinkPage(link.pagePath, lang)}
    </li>
  )
}

export function communityCard(
  community: EventCommunityView,
  path: string,
  label: string,
) {
  return (
    <li class="related-link-card-row">
      <a
        class="related-link-card"
        href={path}
        title={`${community.name} ${label}`}
      >
        <CommunityLogo {...logoInput(community, 48)} />
        <span class="related-link-card-text">
          <small>{community.name}</small>
          <strong>{label}</strong>
        </span>
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </a>
    </li>
  )
}

/** Community cards lead to the shown page. Other links keep their chip (F45-AC44..47). */
export const viewerLinksFrame = (links: readonly ViewerLink[], lang: Lang) =>
  links.length === 0 ? (
    ''
  ) : (
    <section class="related-links" data-viewer-frame="links">
      <h2 id="related-links">{text[lang].heading}</h2>
      <ul aria-labelledby="related-links">
        {links.map((link) =>
          link.community && link.pagePath
            ? communityCard(link.community, link.pagePath, linkLabelOf(link))
            : linkChip(link, lang),
        )}
      </ul>
    </section>
  )
