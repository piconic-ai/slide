/** @jsxImportSource hono/jsx */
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

/**
 * Where the viewer shows a deck's related links (video, article, other),
 * under the description and above the article: one round link each, in the
 * order they were added, wrapping onto more lines. With none it holds
 * nothing at all, heading and white space included. Each link is `rel="noopener
 * nofollow ugc"` and opens in the same tab; it sends no `noreferrer`, so the
 * page it leaves is known to the target as for any other link. With scripts,
 * pressing one first shows the whole address it leads to (`link-check.ts`).
 * A link whose page of links shows has, beside it, a second link to that
 * page on this site (F45-AC18); the others have none.
 */
export const viewerLinksFrame = (links: readonly ViewerLink[], lang: Lang) =>
  links.length === 0 ? (
    ''
  ) : (
    <section class="related-links" data-viewer-frame="links">
      <h2 id="related-links">{text[lang].heading}</h2>
      <ul aria-labelledby="related-links">
        {links.map((link) => {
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
                <span class="related-link-kind">
                  {kindNames[lang][link.kind]}
                </span>
                <span class="related-link-title">{linkLabelOf(link)}</span>
                {link.title !== null && (
                  <span class="related-link-site">{siteNameOf(link.href)}</span>
                )}
              </a>
              {viewerLinkPage(link.pagePath, lang)}
            </li>
          )
        })}
      </ul>
    </section>
  )
