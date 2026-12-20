// The addresses and labels of what a person can take out (02-PAGES 08, 09). Pure.
import { routeOf } from '@/zero/shared'
import type { DownloadLink } from '../site/download-links'
import { messages, type Lang } from '../site/i18n'
import type { ExportRole, ExportVersions } from './versions'

/** The slide's own slug: lowercase letters, digits and hyphens only. */
export const slideExportPath = (
  slug: string,
  file: `${ExportRole}.zip` | 'article.md' | 'slide.json',
) =>
  routeOf('GET /my/slides/:deck/export/:file', { params: { deck: slug, file } })

export const ACCOUNT_EXPORT_PATH = routeOf('GET /account/export/account.json')
export const PICTURE_EXPORT_PATH = routeOf('GET /account/export/picture')
export const SMALL_PICTURE_EXPORT_PATH = routeOf(
  'GET /account/export/picture-small',
)

const text = messages({
  ja: {
    published: '公開中の版(zip)',
    prepared: '準備済みの版(zip)',
    article: '記事(Markdown)',
    info: 'スライドの情報(JSON)',
    account: 'アカウントの情報(JSON)',
    picture: 'プロフィール画像',
    smallPicture: 'プロフィール画像の縮小版(96×96)',
  },
  en: {
    published: 'Published version (zip)',
    prepared: 'Prepared version (zip)',
    article: 'Article (Markdown)',
    info: 'Slide information (JSON)',
    account: 'Account information (JSON)',
    picture: 'Profile picture',
    smallPicture: 'Small copy of the profile picture (96×96)',
  },
})

/**
 * What one slide offers: the published version, the prepared one and the
 * article only when there are any, and always its information. Past versions
 * are never linked.
 */
export function slideDownloadLinks(
  input: Readonly<{
    slug: string
    versions: ExportVersions
    hasArticle: boolean
  }>,
  lang: Lang,
): readonly DownloadLink[] {
  const t = text[lang]
  const link = (label: string, href: string): DownloadLink => ({ label, href })
  return [
    ...(input.versions.published
      ? [link(t.published, slideExportPath(input.slug, 'published.zip'))]
      : []),
    ...(input.versions.prepared
      ? [link(t.prepared, slideExportPath(input.slug, 'prepared.zip'))]
      : []),
    ...(input.hasArticle
      ? [link(t.article, slideExportPath(input.slug, 'article.md'))]
      : []),
    link(t.info, slideExportPath(input.slug, 'slide.json')),
  ]
}

/**
 * Which copies of an uploaded picture are kept: none, the picture alone
 * (uploaded before small copies were made), or the picture and its small
 * copy.
 */
export type KeptPicture = 'none' | 'picture' | 'pictureAndSmall'

/**
 * What the account offers: its information, the picture when there is one,
 * and its small copy when that was kept too.
 */
export function accountDownloadLinks(
  input: Readonly<{ picture: KeptPicture }>,
  lang: Lang,
): readonly DownloadLink[] {
  const t = text[lang]
  return [
    { label: t.account, href: ACCOUNT_EXPORT_PATH },
    ...(input.picture !== 'none'
      ? [{ label: t.picture, href: PICTURE_EXPORT_PATH }]
      : []),
    ...(input.picture === 'pictureAndSmall'
      ? [{ label: t.smallPicture, href: SMALL_PICTURE_EXPORT_PATH }]
      : []),
  ]
}
