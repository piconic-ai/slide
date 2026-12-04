import { messages, type Lang } from '../site/i18n'
import { loginContent, missingDeckContent } from './access-content'

// Owner pages render only service markup and the service's own scripts;
// uploaded HTML is never served here.
// The header asks the service who is signed in, hence connect-src.
// The one image a page shows is an author's picture, served by the service: on
// their profile, and as the header's icon when they are signed in.
export const PAGE_POLICY = `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; img-src 'self'`

/**
 * The static top page fetches its recent decks from the same origin and
 * shows each one's cover image: a file of the deck, or the cover the service
 * takes. The decks are not known when the page is answered, so any
 * deployment origin may give an image. No deck is framed. The header's icon
 * is the signed-in author's picture, as on every page.
 */
export const homePagePolicy = (contentBase: URL | null) =>
  contentBase
    ? `${PAGE_POLICY} ${contentBase.protocol}//*.${contentBase.host}`
    : PAGE_POLICY

/**
 * The top page's own policy: the one of the articles, communities and
 * slides pages, and in addition a frame for the service's embed pages,
 * `/embed/…` on the page's own origin, where a card of the timeline turns
 * into the slides (F44-AC27). The other pages keep `homePagePolicy`, which
 * frames nothing; this one is not theirs to share.
 */
export const topPagePolicy = (contentBase: URL | null, origin: string) =>
  `${withStyleAttributes(homePagePolicy(contentBase))}; frame-src ${origin}/embed/`

/**
 * The service's stylesheet and, in addition, style attributes. Only the
 * pages that hold a `DropZone` take this: its progress bar's width is known
 * only while the bytes arrive, so BarefootJS writes it as a style attribute.
 * Every other service page allows the stylesheet alone (`style-src 'self'`).
 */
export const withStyleAttributes = (policy: string) =>
  policy.replace(
    "style-src 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline'",
  )

const accountText = messages({
  ja: {
    signInTitle: 'ログイン',
    signIn: 'メールアドレスに届くコードでログインしてください。',
    signInLink: 'ログイン',
    logout: 'ログアウト',
    deleteAccount: '退会する',
    deleteAccountNote: 'スライド、記事、共有 URL が消えます。',
    exportFirst: '退会の前に、データを書き出せます。',
    exportFirstLink: 'データを書き出す',
    deleteAccountConfirm: '確認のため、ハンドルを入力してください',
    deleteAccountFailedTitle: '退会できませんでした',
    deleteAccountMismatch:
      '入力したハンドルが一致しません。何も削除していません。',
    backToSettings: '設定に戻る',
  },
  en: {
    signInTitle: 'Sign in',
    signIn: 'Sign in with the code sent to your email address.',
    signInLink: 'Sign in',
    logout: 'Sign out',
    deleteAccount: 'Delete account',
    deleteAccountNote: 'Your slides, articles and share URLs will be deleted.',
    exportFirst: 'Before you leave, you can export your data.',
    exportFirstLink: 'Export your data',
    deleteAccountConfirm: 'To confirm, type your handle',
    deleteAccountFailedTitle: 'Could not delete your account',
    deleteAccountMismatch:
      'The handle you typed does not match. Nothing was deleted.',
    backToSettings: 'Back to settings',
  },
})

/** Page titles of the account pages. */
export const accountTitles = (lang: Lang) => accountText[lang]

/**
 * The page asking to sign in. `to` is the page the sign-in comes back to,
 * for a page the login accepts as one (see landingOf).
 */
export const signInPrompt = (lang: Lang, to?: string) =>
  loginContent(accountText[lang], to)

const deckText = messages({
  ja: {
    decks: 'スライド一覧',
    notFoundTitle: '見つかりません',
    notFound: 'スライドが見つかりません',
    deleteFailedTitle: '削除できませんでした',
    deleteMismatch: '入力したスライド名が一致しません。何も削除していません。',
    backToDeck: 'スライドに戻る',
  },
  en: {
    decks: 'Your slides',
    notFoundTitle: 'Not found',
    notFound: 'Slides not found',
    deleteFailedTitle: 'Could not delete',
    deleteMismatch:
      'The slide ID you typed does not match. Nothing was deleted.',
    backToDeck: 'Back to the slides',
  },
})

/** Page titles of the deck pages. */
export const deckTitles = (lang: Lang) => deckText[lang]

export const notFoundBody = (lang: Lang) => missingDeckContent(deckText[lang])
