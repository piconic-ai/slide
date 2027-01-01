/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { PageFieldError } from '@/components/ui/field/server'
import { fieldState } from '../site/field'
import { PageInput } from '@/components/ui/input/server'
import { PageTextarea } from '@/components/ui/textarea/server'
import { routeOf } from '@/zero/shared'
import { CommunityLogo } from '@/components/CommunityLogo'
import { Notice } from '@/components/Notice'
import {
  CommunityPictureField,
  type CommunityPicture,
} from '@/components/CommunityPictureField'
import { ModeratorPanel } from '@/components/ModeratorPanel'
import { editItem, editRow } from '../decks/edit-item'
import { besideSaved, inOneLine, textItem } from '../decks/text-item'
import { websiteLabel } from '../profile/profile-lines'
import type { Moderator } from './moderator-store'
import type { ModeratorNotice } from './moderator-text'
import { profilePath } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import { coverPath, logoPath, type Community } from './community'
import { communityCover, communityLinkLabel } from './community-page'
import { adminNoticeText, adminsItem, deletionItem } from './admin-page'
import { isRefusal, type AdminNotice } from './admin-notice'
import { lineOf, type EditLine, type EditNotice } from './edit-notice'
import {
  DESCRIPTION_MAX,
  MAX_SITES,
  NAME_MAX,
  type DescriptionRefusal,
  type NameRefusal,
  type SiteRefusal,
} from './community-input'
import type { CommunityAdmin } from './admin-store'
import { initialOf, logoInput } from './logo'
import type { EditCommunityForm } from './edit-form'
import {
  COMMUNITY_IMAGES,
  IMAGE_MAX_SIDE,
  IMAGE_RULES,
  type CommunityImage,
} from './image-policy'
import { foldedLinkForms, linkIntro, linkRowIds, linkRows } from './link-fields'
import { defaultSubmit } from './new-page'
import { FrameHelpLink } from '@/components/FrameHelpLink'

const text = messages({
  ja: {
    title: 'コミュニティを編集',
    lines: {
      logo: 'ロゴ',
      cover: 'カバー画像',
      name: '名前',
      description: '説明',
      links: 'リンク',
      gathering: '自動紐づけ',
      handle: 'ハンドル',
    },
    handleNote:
      'あとから変えられません。変える必要があるときは、お問い合わせください。',
    nameProblem: {
      empty: '名前を入力してください。',
      too_long: `名前は ${NAME_MAX} 文字までです。`,
    } satisfies Record<NameRefusal, string>,
    descriptionNote: `${DESCRIPTION_MAX} 文字まで。URL はリンクになりません。`,
    descriptionProblem: {
      too_long: `説明は ${DESCRIPTION_MAX} 文字までです。`,
    } satisfies Record<DescriptionRefusal, string>,
    noCover: 'まだありません',
    upload: '画像をアップロード',
    resetLogo: '頭文字に戻す',
    resetCover: 'カバー画像を削除する',
    coverNote: '横 1600 × 縦 400 を目安に。PNG、JPEG、WebP、2 MB まで。',
    logoNote: 'PNG、JPEG、WebP、1 MB まで。正方形に切り抜きます。',
    sites: 'ほかのリンク',
    sitesNote: `Web サイト、X など。${MAX_SITES} つまで。`,
    site: (n: number) => `ほかのリンク ${n}`,
    siteProblem: {
      invalid: 'https:// で始まる URL を入れてください。',
      too_many: `ほかのリンクは ${MAX_SITES} つまでです。`,
    } satisfies Record<SiteRefusal, string>,
    save: '保存する',
    failed: '保存できませんでした。次の項目を直してください。',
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
    refusedImage:
      '画像を受け取れませんでした。PNG、JPEG、WebP の画像を選び直してください。',
    notices: {
      saved: '保存しました。',
      logo: 'ロゴを変えました。',
      cover: 'カバー画像を変えました。',
      'logo-removed': 'ロゴを頭文字に戻しました。',
      'cover-removed': 'カバー画像を削除しました。',
    },
  },
  en: {
    title: 'Edit community',
    lines: {
      logo: 'Logo',
      cover: 'Cover image',
      name: 'Name',
      description: 'Description',
      links: 'Links',
      gathering: 'Gathers from',
      handle: 'Handle',
    },
    handleNote: 'It cannot be changed later. If it must be, please contact us.',
    nameProblem: {
      empty: 'Enter a name.',
      too_long: `A name is ${NAME_MAX} characters at most.`,
    } satisfies Record<NameRefusal, string>,
    descriptionNote: `${DESCRIPTION_MAX} characters at most. Addresses do not become links.`,
    descriptionProblem: {
      too_long: `A description is ${DESCRIPTION_MAX} characters at most.`,
    } satisfies Record<DescriptionRefusal, string>,
    noCover: 'None yet',
    upload: 'Upload an image',
    resetLogo: 'Back to the initial',
    resetCover: 'Remove cover image',
    coverNote: 'About 1600 × 400. PNG, JPEG or WebP, up to 2 MB.',
    logoNote: 'PNG, JPEG or WebP, up to 1 MB. Cropped to a square.',
    sites: 'Other links',
    sitesNote: `A website, X and so on; up to ${MAX_SITES}.`,
    site: (n: number) => `Other link ${n}`,
    siteProblem: {
      invalid: 'Enter an address starting with https://.',
      too_many: `Up to ${MAX_SITES} other links.`,
    } satisfies Record<SiteRefusal, string>,
    save: 'Save',
    failed: 'It was not saved. Please fix the fields below.',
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
    refusedImage:
      'The image could not be taken. Please choose a PNG, JPEG or WebP image again.',
    notices: {
      saved: 'Saved.',
      logo: 'The logo was changed.',
      cover: 'The cover image was changed.',
      'logo-removed': 'The logo is back to the initial.',
      'cover-removed': 'The cover image was removed.',
    },
  },
})

function noticeLine(notice: EditNotice, lang: Lang) {
  const t = text[lang]
  const known: Readonly<Partial<Record<EditNotice, string>>> = {
    ...t.notices,
    'logo-refused': t.refusedImage,
    'cover-refused': t.refusedImage,
  }
  const words = known[notice]
  const refused = words
    ? notice.endsWith('refused')
    : isRefusal(notice as AdminNotice)
  return (
    <Notice tone={refused ? 'danger' : 'success'} role="status">
      {words ?? adminNoticeText(notice as AdminNotice, lang)}
    </Notice>
  )
}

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

/** The forms of the two pictures: their fields stand in lines of the form around them. */
const pictureForms = (id: string) =>
  COMMUNITY_IMAGES.map((image) => (
    <>
      <form
        id={`community-${image}-form`}
        method="post"
        enctype="multipart/form-data"
        action={routeOf('POST /communities/:id/:image', {
          params: { id, image },
        })}
        hidden
      />
      <form
        id={`community-${image}-remove-form`}
        method="post"
        action={routeOf('POST /communities/:id/:image/remove', {
          params: { id, image },
        })}
        hidden
      />
    </>
  ))

type EditView = Readonly<{
  community: Community
  form: EditCommunityForm
  notice: EditNotice | null
  /** The line to open for the rows that were just added to it or taken from it. */
  open?: EditLine
  admins: readonly CommunityAdmin[]
  viewer: string
  moderators: readonly Moderator[]
  moderatorNotice: ModeratorNotice | undefined
}>

/** The first line with something to mend, in the order of the page. */
function wrongLine({ problems, sites, links }: EditCommunityForm) {
  if (problems.name) return 'name'
  if (problems.description) return 'description'
  if (sites.some((site) => site.problem)) return 'links'
  return problems.links || links.some((link) => link.problem)
    ? 'gathering'
    : null
}

/** What one line needs to know of the page. */
type Line = Readonly<{
  open: boolean
  /** What was just done in it, or why it was refused. */
  told: Child
}>

function logoItem(community: Community, { open, told }: Line, lang: Lang) {
  return editItem(
    {
      id: 'logo',
      name: text[lang].lines.logo,
      value: <CommunityLogo {...logoInput(community, 32)} />,
      open,
    },
    <>
      {told}
      <CommunityPictureField
        field={pictureField(community, 'logo', lang)}
        logoUrl={
          community.logoAt === null
            ? null
            : logoPath(community.id, community.logoAt)
        }
        initial={initialOf(community.name)}
      />
    </>,
  )
}

function coverItem(community: Community, { open, told }: Line, lang: Lang) {
  const t = text[lang]
  return editItem(
    {
      id: 'cover',
      name: t.lines.cover,
      value:
        community.coverAt === null ? (
          <span data-none>{t.noCover}</span>
        ) : (
          <img
            class="community-cover-mark"
            src={coverPath(community.id, community.coverAt)}
            alt=""
            referrerpolicy="no-referrer"
          />
        ),
      open,
    },
    <>
      {told}
      {communityCover(community, lang, { text: community.name })}
      <CommunityPictureField field={pictureField(community, 'cover', lang)} />
    </>,
  )
}

function nameItem({ community, form }: EditView, open: boolean, lang: Lang) {
  const t = text[lang]
  const error = form.problems.name
  return textItem(
    {
      id: 'name',
      name: t.lines.name,
      fields: ['community-name'],
      saved: community.name,
      open,
    },
    lang,
    <>
      <PageInput
        {...fieldState('community-name', { error })}
        {...besideSaved(form.name, community.name)}
        name="name"
        aria-label={t.lines.name}
        required
        maxlength={NAME_MAX * 2}
        value={form.name}
      />
      {error && (
        <PageFieldError id="community-name-error">
          {t.nameProblem[error]}
        </PageFieldError>
      )}
    </>,
  )
}

function descriptionItem(
  { community, form }: EditView,
  open: boolean,
  lang: Lang,
) {
  const t = text[lang]
  const error = form.problems.description
  return textItem(
    {
      id: 'description',
      name: t.lines.description,
      fields: ['community-description'],
      saved: community.description,
      open,
    },
    lang,
    <>
      <PageTextarea
        {...fieldState('community-description', { note: true, error })}
        {...besideSaved(form.description, community.description)}
        name="description"
        aria-label={t.lines.description}
        rows={4}
        maxlength={DESCRIPTION_MAX * 2}
      >
        {'\n'}
        {form.description}
      </PageTextarea>
      {error && (
        <PageFieldError id="community-description-error">
          {t.descriptionProblem[error]}
        </PageFieldError>
      )}
      <p class="field-note" id="community-description-note">
        {t.descriptionNote}
      </p>
    </>,
  )
}

const siteId = (index: number) => `community-site-${index}`

function sitesItem({ community, form }: EditView, open: boolean, lang: Lang) {
  const t = text[lang]
  return textItem(
    {
      id: 'links',
      name: t.lines.links,
      fields: form.sites.map((_, index) => siteId(index)),
      saved: inOneLine(community.sites.map(websiteLabel), lang),
      open,
    },
    lang,
    <div role="group" aria-label={t.sites}>
      {form.sites.map((field, index) => (
        <div class="community-link-row">
          <PageInput
            {...fieldState(siteId(index), { error: field.problem })}
            {...besideSaved(field.value, community.sites[index] ?? '')}
            name="site"
            type="url"
            inputmode="url"
            maxlength={300}
            value={field.value}
            placeholder="https://"
            aria-label={t.site(index + 1)}
          />
          {field.problem && (
            <PageFieldError id={siteId(index) + '-error'}>
              {t.siteProblem[field.problem]}
            </PageFieldError>
          )}
        </div>
      ))}
      <p class="field-note">{t.sitesNote}</p>
    </div>,
  )
}

function gatheringItem(
  { community, form }: EditView,
  open: boolean,
  lang: Lang,
) {
  return textItem(
    {
      id: 'gathering',
      name: text[lang].lines.gathering,
      fields: linkRowIds(form.links),
      saved: inOneLine(
        community.links.map((link) => communityLinkLabel(link, lang)),
        lang,
      ),
      open,
    },
    lang,
    <>
      {linkIntro(lang)}
      {linkRows(
        form.links,
        form.problems.links,
        lang,
        community.links.map((link) => link.url),
      )}
      {foldedLinkForms(lang)}
    </>,
  )
}

/**
 * A community's editing page, for its admins only (F30-AC102): a line for each thing,
 * which says what it is now and opens in place (F30-AC105). The words and the links are
 * one form, saved from any of their lines; a refused form comes back with what was
 * typed, and with the first line to mend open. What is done in any other line is told
 * there, with the line open.
 */
export function editPageBody(view: EditView, lang: Lang) {
  const t = text[lang]
  const { community, notice } = view
  const wrong = wrongLine(view.form)
  const place = lineOf(notice)
  const open =
    view.open ?? place ?? (view.moderatorNotice ? 'moderators' : wrong)
  const line = (id: EditLine): Line => ({
    open: open === id,
    told: notice && place === id ? noticeLine(notice, lang) : null,
  })
  const id = String(community.id)
  return (
    <div class="community-form-page community-edit">
      <a class="back-link" href={profilePath(community.handle)}>
        {community.name}
      </a>
      <h1>{t.title}</h1>
      <FrameHelpLink place="community-edit" lang={lang} />{' '}
      {notice && !place ? noticeLine(notice, lang) : ''}
      {wrong && (
        <Notice tone="danger" role="alert" id="refused">
          {t.failed}
        </Notice>
      )}
      {pictureForms(id)}
      <div class="edit-items">
        {/* The service checks it: a browser cannot point at a field in a closed line. */}
        <form
          method="post"
          action={routeOf('POST /communities/:id/edit', { params: { id } })}
          novalidate
        >
          {defaultSubmit(t.save)}
          {logoItem(community, line('logo'), lang)}
          {coverItem(community, line('cover'), lang)}
          {nameItem(view, open === 'name', lang)}
          {descriptionItem(view, open === 'description', lang)}
          {sitesItem(view, open === 'links', lang)}
          {gatheringItem(view, open === 'gathering', lang)}
        </form>
        {editRow(
          { frame: 'handle', name: t.lines.handle },
          <div class="edit-row-text">
            @{community.handle}
            <p class="field-note">{t.handleNote}</p>
          </div>,
        )}
        {adminsItem(view, line('admins'), lang)}
        <ModeratorPanel
          communityId={id}
          initial={view.moderators}
          notice={view.moderatorNotice}
          open={open === 'moderators'}
          lang={lang}
        />
        {deletionItem(community, line('delete'), lang)}
      </div>
    </div>
  )
}

export const editPageTitle = (lang: Lang) => text[lang].title
