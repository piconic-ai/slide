/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { RelationshipForm } from '@/components/RelationshipForm'
import { RelationshipSignIn } from '@/components/RelationshipSignIn'
import type { Handle } from '../share/handle'
import { profilePath } from '../share/path'
import { messages, type Lang } from '../site/i18n'
import { homeText } from '../site/home-text'
import type { LoginPromptKind } from '../site/login-prompt-text'
import { PLUS_MARK } from '../site/plus-mark'

const text = messages({
  ja: {
    follow: 'フォロー',
    followBack: 'フォローバック',
    followsYou: 'フォローされています',
    following: 'フォロー中',
    unfollowShort: '解除する',
    confirm: (handle: Handle) => `@${handle} さんをフォローしますか？`,
    effect: (handle: Handle) =>
      `@${handle} さんが新しいスライドを公開すると、お知らせに届きます。相手には、あなたがフォローしたことが伝わります。フォローは、自分のプロフィールの「フォロー中」で解除できます。`,
    submit: 'フォローする',
    confirmRelease: (handle: Handle) =>
      `@${handle} さんのフォローを解除しますか？`,
    releaseTitle: 'フォローの解除',
    releaseEffect: (handle: Handle) =>
      `解除すると、@${handle} さんが新しいスライドを公開しても、お知らせは届かなくなります。`,
    release: 'フォローを解除する',
    followOf: (handle: Handle) => `@${handle} さんをフォローする`,
    followBackOf: (handle: Handle) => `@${handle} さんをフォローバックする`,
    releaseOf: (handle: Handle) => `@${handle} さんのフォローを解除する`,
    muted: (handle: Handle) =>
      `@${handle} さんをフォローするには、先に設定でミュートを解除してください。`,
    settings: 'ミュートの設定を開く',
    signIn: 'フォローするには、ログインが必要です。',
    refused: 'この人はフォローできません。',
    back: '戻る',
  },
  en: {
    follow: 'Follow',
    followBack: 'Follow back',
    followsYou: 'Follows you',
    following: 'Following',
    unfollowShort: 'Unfollow',
    confirm: (handle: Handle) => `Follow @${handle}?`,
    effect: (handle: Handle) =>
      `You’ll receive a notification when @${handle} publishes new slides. They’ll be notified that you followed them. You can unfollow them under Following on your profile.`,
    submit: 'Follow',
    confirmRelease: (handle: Handle) => `Unfollow @${handle}?`,
    releaseTitle: 'Unfollow',
    releaseEffect: (handle: Handle) =>
      `If you unfollow @${handle}, you’ll stop receiving notifications when they publish new slides.`,
    release: 'Unfollow',
    followOf: (handle: Handle) => `Follow @${handle}`,
    followBackOf: (handle: Handle) => `Follow @${handle} back`,
    releaseOf: (handle: Handle) => `Unfollow @${handle}`,
    muted: (handle: Handle) =>
      `To follow @${handle}, unmute them in settings first.`,
    settings: 'Open mute settings',
    signIn: 'Sign in to follow this author.',
    refused: 'You can’t follow this person.',
    back: 'Go back',
  },
})

/**
 * What a reader can do about an author: nothing, follow once signed in (the
 * reader is not), follow, or unfollow.
 */
export type FollowState = 'none' | 'signed-out' | 'can-follow' | 'following'

export type ViewerAuthorState = FollowState | 'muted'

export const followTitle = (lang: Lang, following = false) =>
  following ? text[lang].releaseTitle : text[lang].follow

/** What the "+" of the viewer is called (F21-AC72), as that of the top page. */
export const viewerFollowLabels = (handle: string, lang: Lang) => ({
  label: homeText[lang].followOf('@' + handle),
  backLabel: homeText[lang].followBackOf('@' + handle),
})

/** The same "+" for a reader who has to sign in first (F21-AC73). */
export function signedOutFollowLink(handle: string, slide: string, lang: Lang) {
  const { label } = viewerFollowLabels(handle, lang)
  return (
    <span class="follow-face">
      <a
        class="plus"
        data-slide-return=""
        data-login-prompt="follow"
        aria-haspopup="dialog"
        href={routeOf('GET /follows/new', { query: { handle, slide } })}
        title={label}
        aria-label={label}
      >
        <svg viewBox="0 0 28 28" aria-hidden="true">
          <path d={PLUS_MARK} />
        </svg>
      </a>
    </span>
  )
}

/** A form a follow button sends: where, and the hidden fields it carries. */
export type FollowFormTarget = Readonly<{
  action: string
  fields: Readonly<Record<string, string>>
}>

/**
 * What a follow button follows, a person or a community: where each press
 * goes, the names of its buttons, and which sign-in prompt asks a reader who
 * is not signed in. Every follow button is the white pill.
 */
export type FollowTarget = Readonly<{
  /** Where the sign-in link leads where no script opens the prompt. */
  signIn: string
  follow: FollowFormTarget
  release: FollowFormTarget
  followName: string
  /** The name of the button where the person already follows the reader. */
  followBackName?: string
  releaseName: string
  /** The same with the name of its own, where another is shown (F50-AC312). */
  own?: Readonly<{ followName: string; releaseName: string }>
  prompt: LoginPromptKind
}>

const hiddenFields = (fields: Readonly<Record<string, string>>) =>
  Object.entries(fields).map(([name, value]) => (
    <input type="hidden" name={name} value={value} />
  ))

export const followsYouLabel = (lang: Lang) => text[lang].followsYou

/**
 * The button that follows or unfollows at once, without a page between,
 * whatever it follows. A reader who is not signed in gets a link that opens
 * the sign-in prompt of `target.prompt`. Where the person already follows
 * the reader (`followsYou`), the button to follow reads "Follow back".
 */
export function followButton(
  state: FollowState,
  target: FollowTarget,
  lang: Lang,
  followsYou = false,
) {
  if (state === 'none') return ''
  const t = text[lang]
  if (state === 'signed-out')
    return (
      <span class="follow-form">
        <a
          class="button-secondary"
          data-login-prompt={target.prompt}
          aria-haspopup="dialog"
          href={target.signIn}
          aria-label={target.followName}
          data-own-label={target.own?.followName}
        >
          {t.follow}
        </a>
      </span>
    )
  if (state === 'following')
    return (
      <form class="follow-form" method="post" action={target.release.action}>
        {hiddenFields(target.release.fields)}
        <PageButton
          type="submit"
          variant="outline"
          className="following"
          aria-label={target.releaseName}
          data-own-label={target.own?.releaseName}
          title={t.release}
        >
          <span class="state">{t.following}</span>
          <span class="act">{t.unfollowShort}</span>
        </PageButton>
      </form>
    )
  return (
    <form class="follow-form" method="post" action={target.follow.action}>
      {hiddenFields(target.follow.fields)}
      <PageButton
        variant="outline"
        type="submit"
        aria-label={(followsYou && target.followBackName) || target.followName}
        data-own-label={target.own?.followName}
      >
        {followsYou ? t.followBack : t.follow}
      </PageButton>
    </form>
  )
}

/**
 * The button that follows or unfollows a person at once. `back` is the page
 * it sits on, where the reader returns: a profile, or one of a profile's
 * lists of people. In a list every row has a button, so `named` puts the
 * person in each button's name.
 */
export function followForm(
  state: FollowState,
  handle: Handle,
  back: string,
  lang: Lang,
  named = false,
  followsYou = false,
) {
  const t = text[lang]
  return followButton(
    state,
    {
      signIn: routeOf('GET /follows/new', { query: { handle, slide: back } }),
      follow: {
        action: routeOf('POST /follows'),
        fields: { handle, slide: back },
      },
      release: {
        action: routeOf('POST /follows/:handle/release', {
          params: { handle },
        }),
        fields: { slide: back },
      },
      followName: named ? t.followOf(handle) : t.follow,
      // Follow back always names the person, as F21-AC68 asks.
      followBackName: t.followBackOf(handle),
      releaseName: named ? t.releaseOf(handle) : t.release,
      prompt: 'follow',
    },
    lang,
    followsYou,
  )
}

/**
 * The follow button of a profile whose author does not take this reader's
 * follow: pressed, it does nothing, and the line under it says only that.
 */
export function refusedFollowForm(lang: Lang) {
  const t = text[lang]
  return (
    <div class="follow-refused">
      <PageButton
        variant="outline"
        type="button"
        disabled
        aria-describedby="follow-refused"
      >
        {t.follow}
      </PageButton>
      <p class="field-note" id="follow-refused">
        {t.refused}
      </p>
    </div>
  )
}

/** The page /follows/new shows a reader whose follow would not be kept. */
export function refusedFollowBody(slide: string, lang: Lang) {
  const t = text[lang]
  return (
    <div class="narrow">
      <h1>{t.follow}</h1>
      <p>{t.refused}</p>
      <p>
        <a class="button-secondary" href={slide}>
          {t.back}
        </a>
      </p>
    </div>
  )
}

/** The follow button beside an author's name on their profile. */
export const profileFollowForm = (
  state: FollowState,
  handle: Handle,
  lang: Lang,
  followsYou = false,
) => followForm(state, handle, profilePath(handle), lang, false, followsYou)

export function followFormBody(
  handle: Handle,
  slide: string,
  following: boolean,
  lang: Lang,
) {
  const t = text[lang]
  const action = following
    ? routeOf('POST /follows/:handle/release', { params: { handle } })
    : routeOf('POST /follows')
  return (
    <RelationshipForm
      heading={following ? t.confirmRelease(handle) : t.confirm(handle)}
      effect={following ? t.releaseEffect(handle) : t.effect(handle)}
      action={action}
      handle={following ? undefined : handle}
      back={slide}
      submit={following ? t.release : t.submit}
      backLabel={t.back}
    />
  )
}

export function mutedFollowBody(handle: Handle, slide: string, lang: Lang) {
  const t = text[lang]
  return (
    <div class="narrow">
      <h1>{t.follow}</h1>
      <p>{t.muted(handle)}</p>
      <p>
        <a
          class="button-primary"
          href={routeOf('GET /settings/blocks') + '#mutes'}
        >
          {t.settings}
        </a>
      </p>
      <p>
        <a class="button-secondary" href={slide}>
          {t.back}
        </a>
      </p>
    </div>
  )
}

export function followSignInBody(
  slide: string,
  signInLink: string,
  lang: Lang,
) {
  const t = text[lang]
  return (
    <RelationshipSignIn
      layout="narrow"
      heading={t.follow}
      explanation={t.signIn}
      back={slide}
      signIn={signInLink}
      backLabel={t.back}
    />
  )
}
