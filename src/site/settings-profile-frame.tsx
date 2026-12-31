/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx'
import { DeckTextValue } from '@/components/DeckTextValue'
import { FaceImage } from '@/components/FaceImage'
import { editItem } from '../decks/edit-item'
import { PageFieldError } from '@/components/ui/field/server'
import { fieldState } from './field'
import { PageInput } from '@/components/ui/input/server'
import { PageTextarea } from '@/components/ui/textarea/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import type { ProfileFields, ProfileProblem } from '../profile/profile-input'
import {
  BIO_MAX,
  LINKS_MAX,
  LOCATION_MAX,
  NAME_MAX,
} from '../profile/profile-lines'
import type { UrlRefusal } from '../profile/profile-lines'
import { initialOf } from '../follows/people'
import { ProfilePictureField } from '@/components/ProfilePictureField'
import type { PictureRefusal } from '../profile/picture-policy'
import { messages, type Lang } from './i18n'
import { FrameHelpLink } from '@/components/FrameHelpLink'

const urlRefusal = (lang: 'ja' | 'en') =>
  ({
    ja: {
      invalid: 'URL の形が正しくありません。https:// から書いてください。',
      not_https: 'https:// で始まる URL だけ使えます。',
      too_long: 'URL が長すぎます(2048 文字まで)。',
    },
    en: {
      invalid: 'That is not a valid URL. Start it with https://.',
      not_https: 'Only URLs that start with https:// can be used.',
      too_long: 'That URL is too long (2048 characters at most).',
    },
  })[lang] satisfies Record<UrlRefusal, string>

const text = messages({
  ja: {
    intro: 'プロフィールに出ます。',
    name: '表示名',
    bio: '自己紹介',
    location: '場所',
    website: 'Web サイト',
    links: 'SNS のリンク',
    none: 'まだありません',
    unsaved: '保存していません',
    cancel: 'やめる',
    saveFirst: 'まだ保存していません。先に、保存するか、やめてください。',
    lines: { picture: '画像', links: 'SNS' },
    linksNote: `X、Bluesky、GitHub など。${LINKS_MAX} つまで。`,
    link: (n: number) => `SNS のリンク ${n}`,
    picture: 'プロフィール画像',
    pickPicture: '画像を選ぶ',
    removePicture: 'アップロードしたプロフィール画像を外す',
    useGravatar: 'Gravatar の画像を使う',
    pictureNote:
      'アップロードした画像があればそれを、なければメールアドレスの Gravatar の画像を、どちらもなければ頭文字を出します。PNG、JPEG、WebP が使えます(1 MB まで)。選んだ画像は、中央を正方形に切り出し、ブラウザの中で 256×256 に縮めてから送ります。',
    pictureSaved: 'プロフィール画像を変えました。',
    pictureRemoved: 'アップロードしたプロフィール画像を外しました。',
    pictureRefusal: {
      no_file: '画像を選んでください。',
      not_shrunk:
        'この画像は受け付けられませんでした。もう一度、画像を選んでください。',
    } satisfies Record<PictureRefusal, string>,
    pictureChoice: {
      tooLarge: '画像は 1 MB までです。',
      unsupported: 'PNG、JPEG、WebP の画像だけ使えます。',
      unreadable: '画像として読めませんでした。別の画像を選んでください。',
      tooWide: '画像の縦か横が長すぎます(8192 ピクセルまで)。',
      cannotShrink:
        'このブラウザでは画像を縮められないため、プロフィール画像を変えられません。新しいブラウザでお試しください。',
      noScript:
        'スクリプトが動かないため、プロフィール画像を変えられません。画像は、このページがブラウザの中で 256×256 に縮めてから送ります。スクリプトを有効にして、開き直してください。',
    },
    save: '保存する',
    saved: 'プロフィールを保存しました。',
    failed: '保存できませんでした。次の項目を直してください。',
    nameEmpty: '表示名を入力してください。',
    tooLong: (max: number) => `${max} 文字までです。`,
    tooManyLinks: `SNS のリンクは ${LINKS_MAX} つまでです。`,
    url: urlRefusal('ja'),
  },
  en: {
    intro: 'This is shown on your profile.',
    name: 'Display name',
    bio: 'Bio',
    location: 'Location',
    website: 'Website',
    links: 'Social links',
    none: 'Not written yet',
    unsaved: 'Not saved',
    cancel: 'Cancel',
    saveFirst: 'Not saved yet. Save it or cancel it first.',
    lines: { picture: 'Picture', links: 'Social links' },
    linksNote: `X, Bluesky, GitHub and so on; up to ${LINKS_MAX}.`,
    link: (n: number) => `Social link ${n}`,
    picture: 'Profile picture',
    pickPicture: 'Choose an image',
    removePicture: 'Remove the uploaded profile picture',
    useGravatar: 'Use my Gravatar picture',
    pictureNote:
      'The uploaded image is shown if there is one, otherwise the Gravatar picture of your email address, otherwise your initial. PNG, JPEG and WebP work (up to 1 MB). The image you choose is cut to a square from its middle and shrunk to 256 × 256 in your browser before it is sent.',
    pictureSaved: 'Your profile picture was changed.',
    pictureRemoved: 'The uploaded profile picture was removed.',
    pictureRefusal: {
      no_file: 'Choose an image.',
      not_shrunk: 'This image was not accepted. Please choose the image again.',
    } satisfies Record<PictureRefusal, string>,
    pictureChoice: {
      tooLarge: 'An image is 1 MB at most.',
      unsupported: 'Only PNG, JPEG and WebP images can be used.',
      unreadable: 'That could not be read as an image. Please choose another.',
      tooWide: 'The image is too wide or too tall (8192 pixels at most).',
      cannotShrink:
        'This browser cannot shrink the image, so your profile picture cannot be changed here. Please try a recent browser.',
      noScript:
        'Your profile picture cannot be changed with scripts turned off: this page shrinks the image to 256 × 256 in your browser before sending it. Turn scripts on and open the page again.',
    },
    save: 'Save',
    saved: 'Your profile was saved.',
    failed: 'It was not saved. Please fix the fields below.',
    nameEmpty: 'Enter a display name.',
    tooLong: (max: number) => `Up to ${max} characters.`,
    tooManyLinks: `Up to ${LINKS_MAX} social links.`,
    url: urlRefusal('en'),
  },
})

/** What the profile frame shows: the typed fields, and what was wrong. */
export type ProfileFormView = Readonly<{
  fields: ProfileFields
  /** What is saved: a refused form comes back with what was typed. */
  stored: ProfileFields
  problems: readonly ProfileProblem[]
  /** The profile was just saved. */
  saved: boolean
  picture: PictureView
}>

/** The picture part of the frame: what shows now, and what just happened. */
export type PictureView = Readonly<{
  /** Where the picture is served from, with the time it was put up. */
  src: string
  /** Whether an uploaded picture exists, and so can be removed. */
  uploaded: boolean
  result:
    | Readonly<{ kind: 'none' }>
    | Readonly<{ kind: 'changed' | 'removed' }>
    | Readonly<{ kind: 'refused'; reason: PictureRefusal }>
}>

type Text = (typeof text)[Lang]

/** The message for one problem, in the author's language. */
export function problemMessage(problem: ProfileProblem, t: Text): string {
  switch (problem.field) {
    case 'name':
      return problem.reason === 'empty' ? t.nameEmpty : t.tooLong(NAME_MAX)
    case 'bio':
      return t.tooLong(BIO_MAX)
    case 'location':
      return t.tooLong(LOCATION_MAX)
    case 'website':
    case 'link':
      return t.url[problem.reason]
    case 'links':
      return t.tooManyLinks
  }
}

const TEXT_LINES = ['name', 'bio', 'location', 'website', 'links'] as const
type TextLine = (typeof TEXT_LINES)[number]

/** The address of a page without what every address has: a site is its name alone. */
const shortUrl = (url: string) =>
  url.replace(/^https:\/\//i, '').replace(/^([^/?#]+)\/$/, '$1')

/** What a line says of what is saved. */
function savedLine(line: TextLine, stored: ProfileFields, lang: Lang) {
  if (line === 'website') return shortUrl(stored.website)
  if (line !== 'links') return stored[line]
  return stored.links.map(shortUrl).join(lang === 'ja' ? '、' : ', ')
}

const linesOf = (text: string) => text.replace(/\r\n?/g, '\n')

/** A field of a refused form says what is saved, so that its line can tell the difference. */
const besideSaved = (typed: string, stored: string) =>
  linesOf(typed) === linesOf(stored) ? {} : { 'data-saved': linesOf(stored) }

const pictureNotice = (result: PictureView['result'], t: Text) => {
  if (result.kind === 'none') return null
  if (result.kind === 'refused')
    return { kind: 'error' as const, message: t.pictureRefusal[result.reason] }
  const message = result.kind === 'changed' ? t.pictureSaved : t.pictureRemoved
  return { kind: 'success' as const, message }
}

/**
 * Where settings let the author write their profile: a line for each thing, which says
 * what it is now and opens into its field (F28-AC129). One form holds all of them:
 * whichever line is saved, nothing that was typed in another is lost. A refused form
 * comes back with what was typed, and with the first line to mend open.
 */
export const settingsProfileFrame = (view: ProfileFormView, lang: Lang) => {
  const t = text[lang]
  const { fields, stored, problems, picture } = view
  const messageFor = (match: (problem: ProfileProblem) => boolean) => {
    const found = problems.find(match)
    return found ? problemMessage(found, t) : undefined
  }
  const wrong = (field: ProfileProblem['field']) =>
    messageFor((p) => p.field === field)
  const notice = pictureNotice(picture.result, t)
  const slots = Array.from({ length: LINKS_MAX }, (_, i) => i)
  const linkId = (index: number) => `profile-link-${index}`
  const open = notice
    ? 'picture'
    : TEXT_LINES.find(
        (line) => wrong(line) || (line === 'links' && wrong('link')),
      )
  const words = (line: Exclude<TextLine, 'links'>) => ({
    ...fieldState('profile-' + line, { error: wrong(line) }),
    ...besideSaved(fields[line], stored[line]),
    name: line,
    'aria-label': t[line],
  })
  /** The end of every line: its buttons, and what its script shows when they are due. */
  const lineEnd = (
    <>
      <p class="field-error" role="alert" hidden data-not-saved>
        {t.saveFirst}
      </p>
      <div class="edit-item-buttons">
        <PageButton type="submit">{t.save}</PageButton>
        <PageButton type="button" variant="outline" hidden data-give-up>
          {t.cancel}
        </PageButton>
      </div>
    </>
  )
  const textItem = (line: TextLine, body: Child) => {
    const id = 'profile-' + line
    const error = wrong(line)
    return editItem(
      {
        id: line,
        name: line === 'links' ? t.lines.links : t[line],
        open: open === line,
        value: (
          <DeckTextValue
            fields={line === 'links' ? slots.map(linkId) : [id]}
            saved={savedLine(line, stored, lang)}
            none={t.none}
            unsaved={t.unsaved}
          />
        ),
      },
      <>
        {body}
        {error && <PageFieldError id={id + '-error'}>{error}</PageFieldError>}
        {lineEnd}
      </>,
    )
  }
  return (
    <section class="panel" id="profile">
      <p class="field-note">{t.intro}</p>
      <FrameHelpLink place="settings-profile" lang={lang} />{' '}
      {view.saved ? (
        <Notice tone="success" role="status">
          {t.saved}
        </Notice>
      ) : (
        ''
      )}{' '}
      {problems.length > 0 ? (
        <Notice tone="danger" role="alert">
          {t.failed}
        </Notice>
      ) : (
        ''
      )}
      <form
        method="post"
        action={routeOf('POST /settings/profile')}
        class="profile-form"
      >
        <div class="edit-items">
          {editItem(
            {
              id: 'picture',
              name: t.lines.picture,
              open: open === 'picture',
              value: (
                <>
                  <span class="settings-face" aria-hidden="true">
                    {initialOf(stored.name)}
                    <FaceImage src={picture.src} />
                  </span>
                  <DeckTextValue
                    fields={['profile-gravatar']}
                    saved=""
                    none=""
                    unsaved={t.unsaved}
                  />
                </>
              ),
            },
            <>
              <ProfilePictureField
                initial={initialOf(fields.name)}
                imageUrl={picture.src}
                uploaded={picture.uploaded}
                useGravatar={fields.useGravatar}
                savedGravatar={stored.useGravatar}
                heading={t.picture}
                pick={t.pickPicture}
                remove={t.removePicture}
                gravatar={t.useGravatar}
                note={t.pictureNote}
                choice={t.pictureChoice}
                notice={notice}
              />
              {lineEnd}
            </>,
          )}
          {/* An empty name is refused by the service, which opens its line: a browser
              cannot point at a field in a line that is closed. */}
          {textItem(
            'name',
            <PageInput
              {...words('name')}
              autocomplete="nickname"
              aria-required="true"
              value={fields.name}
            />,
          )}
          {textItem(
            'bio',
            <PageTextarea {...words('bio')} rows={3}>
              {'\n'}
              {fields.bio}
            </PageTextarea>,
          )}
          {textItem(
            'location',
            <PageInput
              {...words('location')}
              autocomplete="off"
              value={fields.location}
            />,
          )}
          {textItem(
            'website',
            <PageInput
              {...words('website')}
              inputmode="url"
              autocomplete="url"
              placeholder="https://"
              value={fields.website}
            />,
          )}
          {textItem(
            'links',
            <div class="field" role="group" aria-label={t.links}>
              {slots.map((index) => {
                const typed = fields.links[index] ?? ''
                const error = messageFor(
                  (p) => p.field === 'link' && p.index === index,
                )
                return (
                  <>
                    {' '}
                    <PageInput
                      {...fieldState(linkId(index), { error })}
                      {...besideSaved(typed, stored.links[index] ?? '')}
                      name="link"
                      inputmode="url"
                      placeholder="https://"
                      aria-label={t.link(index + 1)}
                      value={typed}
                    />
                    {error && (
                      <PageFieldError id={linkId(index) + '-error'}>
                        {error}
                      </PageFieldError>
                    )}
                  </>
                )
              })}{' '}
              <p class="field-note">{t.linksNote}</p>
            </div>,
          )}
        </div>
      </form>
      <form
        id="picture-upload"
        method="post"
        action={routeOf('POST /settings/picture')}
        enctype="multipart/form-data"
      >
        {/* The script puts the small copy of the chosen picture here. */}
        <input type="file" name="picture_small" hidden />
      </form>
      <form
        id="picture-remove"
        method="post"
        action={routeOf('POST /settings/picture/remove')}
      />
    </section>
  )
}
