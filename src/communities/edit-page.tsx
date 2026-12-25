/** @jsxImportSource hono/jsx */
import { PageInput } from '@/components/ui/input/server'
import { PageTextarea } from '@/components/ui/textarea/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { CommunityAppearance } from '@/components/CommunityAppearance'
import type { CommunityPicture } from '../../components/CommunityPictureField'
import { ModeratorPanel } from '@/components/ModeratorPanel'
import type { Moderator } from './moderator-store'
import type { ModeratorNotice } from './moderator-text'
import { profilePath } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import { SERVICE_NAME } from '../site/service'
import { communityCoverOf, logoPath, type Community } from './community'
import { adminNoticeText, adminsPanel, deletePanel } from './admin-page'
import { isRefusal, type AdminNotice } from './admin-notice'
import {
  DESCRIPTION_MAX,
  MAX_SITES,
  NAME_MAX,
  type DescriptionRefusal,
  type NameRefusal,
  type SiteRefusal,
} from './community-input'
import type { CommunityAdmin } from './admin-store'
import { initialOf, letterTone } from './logo'
import {
  COMMUNITY_COLORS,
  coverShades,
  type CommunityColor,
} from '../site/cover-pattern'
import type { EditCommunityForm } from './edit-form'
import {
  IMAGE_MAX_SIDE,
  IMAGE_RULES,
  type CommunityImage,
} from './image-policy'
import { linkFields } from './link-fields'
import { defaultSubmit } from './new-page'
import { FrameHelpLink } from '@/components/FrameHelpLink'

/** What the last action on the editing page left to say. */
export type EditNotice =
  | 'saved'
  | 'logo'
  | 'cover'
  | 'logo-removed'
  | 'cover-removed'
  | 'image-refused'
  | null

export const EDIT_NOTICES: readonly Exclude<EditNotice, null>[] = [
  'saved',
  'logo',
  'cover',
  'logo-removed',
  'cover-removed',
  'image-refused',
]

const text = messages({
  ja: {
    title: 'コミュニティを編集',
    handle: 'ハンドル',
    handleNote:
      'ハンドルはあとから変えられません。変える必要があるときは、お問い合わせください。',
    name: '名前',
    nameProblem: {
      empty: '名前を入力してください。',
      too_long: `名前は ${NAME_MAX} 文字までです。`,
    } satisfies Record<NameRefusal, string>,
    description: '説明',
    descriptionNote: `${DESCRIPTION_MAX} 文字まで。URL はリンクになりません。`,
    descriptionProblem: {
      too_long: `説明は ${DESCRIPTION_MAX} 文字までです。`,
    } satisfies Record<DescriptionRefusal, string>,
    color: '色',
    colorNote:
      '既定のカバー画像の模様、ロゴの頭文字の地、フォローしている人の新着のカードの印に使います。',
    colorNames: {
      red: '赤',
      orange: '橙',
      yellow: '黄',
      green: '緑',
      navy: '紺',
    } satisfies Record<CommunityColor, string>,
    colorProblem: '5 色の見本から 1 つを選んでください。',
    logo: 'ロゴ',
    cover: 'カバー画像',
    upload: '画像をアップロード',
    resetLogo: '頭文字に戻す',
    resetCover: '既定の模様に戻す',
    coverNote: '横 1600 × 縦 400 を目安に。PNG、JPEG、WebP、2 MB まで。',
    logoNote: 'PNG、JPEG、WebP、1 MB まで。正方形に切り抜きます。',
    sites: `ほかのリンク(Web サイト、X など。${MAX_SITES} つまで)`,
    site: (n: number) => `ほかのリンク ${n}`,
    siteProblem: {
      invalid: 'https:// で始まる URL を入れてください。',
      too_many: `ほかのリンクは ${MAX_SITES} つまでです。`,
    } satisfies Record<SiteRefusal, string>,
    save: '保存する',
    cancel: 'やめる',
    choice: {
      tooLarge: (mb: number) => `画像は ${mb} MB までです。`,
      unsupported: 'PNG、JPEG、WebP の画像だけ使えます。',
      unreadable: '画像として読めませんでした。別の画像を選んでください。',
      tooWide: `画像の縦か横が長すぎます(${IMAGE_MAX_SIDE} ピクセルまで)。`,
      cannotShrink:
        'このブラウザでは画像を縮められないため、画像を変えられません。新しいブラウザでお試しください。',
    },
    noScript:
      'スクリプトが動かないため、画像を変えられません。画像は、このページがブラウザの中で縮めてから送ります。',
    notices: {
      saved: '保存しました。',
      logo: 'ロゴを変えました。',
      cover: 'カバー画像を変えました。',
      'logo-removed': 'ロゴを頭文字に戻しました。',
      'cover-removed': 'カバー画像を既定の模様に戻しました。',
      'image-refused':
        '画像を受け取れませんでした。PNG、JPEG、WebP の画像を選び直してください。',
    } satisfies Record<Exclude<EditNotice, null>, string>,
  },
  en: {
    title: 'Edit community',
    handle: 'Handle',
    handleNote:
      'A handle cannot be changed later. If it must be, please contact us.',
    name: 'Name',
    nameProblem: {
      empty: 'Enter a name.',
      too_long: `A name is ${NAME_MAX} characters at most.`,
    } satisfies Record<NameRefusal, string>,
    description: 'Description',
    descriptionNote: `${DESCRIPTION_MAX} characters at most. Addresses do not become links.`,
    descriptionProblem: {
      too_long: `A description is ${DESCRIPTION_MAX} characters at most.`,
    } satisfies Record<DescriptionRefusal, string>,
    color: 'Color',
    colorNote:
      'Used for the default cover pattern, behind the initial of the logo, and for the mark on the cards in followers’ news.',
    colorNames: {
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      navy: 'Navy',
    } satisfies Record<CommunityColor, string>,
    colorProblem: 'Choose one of the five colors.',
    logo: 'Logo',
    cover: 'Cover image',
    upload: 'Upload an image',
    resetLogo: 'Back to the initial',
    resetCover: 'Back to the default pattern',
    coverNote: 'About 1600 × 400. PNG, JPEG or WebP, up to 2 MB.',
    logoNote: 'PNG, JPEG or WebP, up to 1 MB. Cropped to a square.',
    sites: `Other links (a website, X and so on; up to ${MAX_SITES})`,
    site: (n: number) => `Other link ${n}`,
    siteProblem: {
      invalid: 'Enter an address starting with https://.',
      too_many: `Up to ${MAX_SITES} other links.`,
    } satisfies Record<SiteRefusal, string>,
    save: 'Save',
    cancel: 'Cancel',
    choice: {
      tooLarge: (mb: number) => `An image is ${mb} MB at most.`,
      unsupported: 'Only PNG, JPEG and WebP images can be used.',
      unreadable: 'That could not be read as an image. Please choose another.',
      tooWide: `The image is too wide or too tall (${IMAGE_MAX_SIDE} pixels at most).`,
      cannotShrink:
        'This browser cannot shrink the image, so it cannot be changed here. Please try a recent browser.',
    },
    noScript:
      'Images cannot be changed with scripts turned off: this page shrinks the image in your browser before sending it.',
    notices: {
      saved: 'Saved.',
      logo: 'The logo was changed.',
      cover: 'The cover image was changed.',
      'logo-removed': 'The logo is back to the initial.',
      'cover-removed': 'The cover image is back to the default pattern.',
      'image-refused':
        'The image could not be taken. Please choose a PNG, JPEG or WebP image again.',
    } satisfies Record<Exclude<EditNotice, null>, string>,
  },
})

function noticeLine(notice: EditNotice | AdminNotice, lang: Lang) {
  if (notice === null) return ''
  const edit = EDIT_NOTICES.find((known) => known === notice)
  const refused = edit
    ? edit.endsWith('refused')
    : isRefusal(notice as AdminNotice)
  return (
    <Notice tone={refused ? 'danger' : 'success'} role="status">
      {edit
        ? text[lang].notices[edit]
        : adminNoticeText(notice as AdminNotice, lang)}
    </Notice>
  )
}

const errorLine = (id: string, words: string | null) =>
  words ? (
    <p class="field-error" id={id + '-error'}>
      {words}
    </p>
  ) : null

function pictureField(
  community: Community,
  image: CommunityImage,
  lang: Lang,
): CommunityPicture {
  const t = text[lang]
  const { side, aspect, noUpscale, maxBytes } = IMAGE_RULES[image]
  const logo = image === 'logo'
  const hasImage = (logo ? community.logoAt : community.coverAt) !== null
  return {
    image,
    limits: {
      side,
      aspect,
      noUpscale,
      maxBytes,
      maxSide: IMAGE_MAX_SIDE,
      sniff: true,
    },
    label: t.upload,
    reset: hasImage ? (logo ? t.resetLogo : t.resetCover) : null,
    note: logo ? t.logoNote : t.coverNote,
    noScript: t.noScript,
    errors: {
      ...t.choice,
      tooLarge: t.choice.tooLarge(maxBytes / 1024 / 1024),
    },
  }
}

function siteRows(form: EditCommunityForm, lang: Lang) {
  const t = text[lang]
  return (
    <fieldset class="community-links">
      <legend class="field-label">{t.sites}</legend>
      {form.sites.map((field, index) => {
        const id = 'community-site-' + index
        return (
          <div class="community-link-row" key={id}>
            <PageInput
              id={id}
              name="site"
              type="url"
              inputmode="url"
              maxlength={300}
              value={field.value}
              placeholder="https://"
              aria-label={t.site(index + 1)}
              aria-invalid={field.problem ? 'true' : undefined}
              aria-describedby={field.problem ? id + '-error' : undefined}
            />
            {errorLine(id, field.problem ? t.siteProblem[field.problem] : null)}
          </div>
        )
      })}
    </fieldset>
  )
}

/**
 * A community's editing page (F30-AC69), for its admins only: its handle
 * (shown, not changed), name, links, description, color, logo, cover and other
 * links, then "save" and "cancel"; and, below,
 * the parts the admins and deletion add.
 */
export function editPageBody(
  input: Readonly<{
    community: Community
    form: EditCommunityForm
    notice: EditNotice | AdminNotice
    /** The admins and the deletion, drawn by their own parts. */
    admins: readonly CommunityAdmin[]
    viewer: string
    moderators: readonly Moderator[]
    moderatorNotice: ModeratorNotice | undefined
  }>,
  lang: Lang,
) {
  const t = text[lang]
  const { community, form } = input
  const cover = communityCoverOf(community)
  const path = profilePath(community.handle)
  const id = String(community.id)
  return (
    <div class="community-form-page">
      <p>
        <a href={path}>‹ {community.name}</a>
      </p>
      <h1>{t.title}</h1>
      <FrameHelpLink place="community-edit" lang={lang} />{' '}
      {noticeLine(input.notice, lang)}
      <form
        id="community-logo-form"
        method="post"
        enctype="multipart/form-data"
        action={routeOf('POST /communities/:id/:image', {
          params: { id, image: 'logo' },
        })}
      ></form>
      <form
        id="community-cover-form"
        method="post"
        enctype="multipart/form-data"
        action={routeOf('POST /communities/:id/:image', {
          params: { id, image: 'cover' },
        })}
      ></form>
      <form
        id="community-logo-remove-form"
        method="post"
        action={routeOf('POST /communities/:id/:image/remove', {
          params: { id, image: 'logo' },
        })}
      ></form>
      <form
        id="community-cover-remove-form"
        method="post"
        action={routeOf('POST /communities/:id/:image/remove', {
          params: { id, image: 'cover' },
        })}
      ></form>
      <form
        class="community-form"
        method="post"
        action={routeOf('POST /communities/:id/edit', { params: { id } })}
      >
        {defaultSubmit(t.save)}
        <div class="field">
          <p class="field-label">{t.handle}</p>
          <p>
            {SERVICE_NAME}/@{community.handle}
          </p>
          <p class="field-note">{t.handleNote}</p>
        </div>
        <div class="field">
          <label for="community-name">{t.name}</label>
          <PageInput
            id="community-name"
            name="name"
            type="text"
            required
            maxlength={NAME_MAX * 2}
            value={form.name}
            aria-invalid={form.problems.name ? 'true' : undefined}
            aria-describedby={
              form.problems.name ? 'community-name-error' : undefined
            }
          />
          {errorLine(
            'community-name',
            form.problems.name ? t.nameProblem[form.problems.name] : null,
          )}
        </div>
        {linkFields(form.links, form.problems.links, lang)}
        <div class="field">
          <label for="community-description">{t.description}</label>
          <PageTextarea
            id="community-description"
            name="description"
            rows={4}
            maxlength={DESCRIPTION_MAX * 2}
            aria-invalid={form.problems.description ? 'true' : undefined}
            aria-describedby={
              form.problems.description
                ? 'community-description-error community-description-note'
                : 'community-description-note'
            }
          >
            {form.description}
          </PageTextarea>
          {errorLine(
            'community-description',
            form.problems.description
              ? t.descriptionProblem[form.problems.description]
              : null,
          )}
          <p class="field-note" id="community-description-note">
            {t.descriptionNote}
          </p>
        </div>
        <CommunityAppearance
          selected={form.color}
          saved={community.color}
          options={COMMUNITY_COLORS.map((value) => ({
            value,
            label: t.colorNames[value],
            tone: letterTone(value),
          }))}
          colorsLabel={t.color}
          colorsNote={t.colorNote}
          colorsError={form.problems.color ? t.colorProblem : null}
          logoLabel={t.logo}
          logoUrl={
            community.logoAt === null
              ? null
              : logoPath(community.id, community.logoAt)
          }
          initial={initialOf(community.name)}
          logo={pictureField(community, 'logo', lang)}
          coverLabel={t.cover}
          coverAlt={
            lang === 'ja'
              ? community.name + ' のカバー画像'
              : 'Cover image of ' + community.name
          }
          coverUrl={cover.kind === 'image' ? cover.url : null}
          shades={
            cover.kind === 'pattern'
              ? coverShades(cover.seed).map(
                  (shade) => ['-light', '', '-dark'][shade]!,
                )
              : []
          }
          cover={pictureField(community, 'cover', lang)}
        />
        {siteRows(form, lang)}
        <div class="flex flex-wrap gap-2">
          <PageButton type="submit">{t.save}</PageButton>
          <a class="button-secondary" href={path}>
            {t.cancel}
          </a>
        </div>
      </form>
      {adminsPanel(input, lang)}
      <ModeratorPanel
        communityId={id}
        initial={input.moderators}
        notice={input.moderatorNotice}
        lang={lang}
      />
      {deletePanel(community, lang)}
    </div>
  )
}

export const editPageTitle = (lang: Lang) => text[lang].title
