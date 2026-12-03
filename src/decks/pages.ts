import type { Context } from 'hono'
import { html } from 'hono/html'
import { pageShell, type PageWidth } from '../site/shell'
import { messages, type Lang } from '../site/i18n'
import { langOf } from '../site/lang'
import { SERVICE_NAME } from '../site/service'
import type { HtmlEscapedString } from 'hono/utils/html'

type Html = HtmlEscapedString | Promise<HtmlEscapedString>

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
  `${homePagePolicy(contentBase).replace("style-src 'unsafe-inline'", "style-src 'self' 'unsafe-inline'")}; frame-src ${origin}/embed/`

export function renderPage<E extends { Bindings: Env }>(
  c: Context<E>,
  title: string,
  body: Html,
  status: 200 | 400 | 401 | 404 | 409 | 413 | 429 | 503 = 200,
  /** Profile covers need the same img hosts as the top page. */
  policy: string = PAGE_POLICY,
  width: PageWidth = 'wide',
) {
  const lang = langOf(c)
  c.header('Content-Security-Policy', policy)
  c.header('Cache-Control', 'no-store')
  c.header('Referrer-Policy', 'no-referrer')
  return c.html(
    pageShell({ lang, title, body, width, url: new URL(c.req.url) }),
    status,
  )
}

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
    deleteAccountLogin: (login: Html) =>
      html`あなたのハンドルは ${login} です。`,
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
    deleteAccountLogin: (login: Html) => html`Your handle is ${login}.`,
    deleteAccountFailedTitle: 'Could not delete your account',
    deleteAccountMismatch:
      'The handle you typed does not match. Nothing was deleted.',
    backToSettings: 'Back to settings',
  },
})

/** Page titles of the account pages, for renderPage. */
export const accountTitles = (lang: Lang) => accountText[lang]

/**
 * The page asking to sign in. `to` is the page the sign-in comes back to,
 * for a page the login accepts as one (see landingOf).
 */
export const signInPrompt = (lang: Lang, to?: string) =>
  html`<h1>${SERVICE_NAME}</h1>
    <p>${accountText[lang].signIn}</p>
    <p>
      <a
        class="button-primary"
        href="/login${to ? `?to=${encodeURIComponent(to)}` : ''}"
        >${accountText[lang].signInLink}</a
      >
    </p>`

export const logoutForm = (lang: Lang) =>
  html`<form method="post" action="/auth/logout">
    <button class="button-secondary">${accountText[lang].logout}</button>
  </form>`

/**
 * Leaving the service, laid out top to bottom: what happens, the way to
 * export one's data first (when the caller has a place for it), a labelled
 * field to type the username into, then the button. The caller gives the
 * heading.
 */
export const accountDeletion = (
  login: string,
  lang: Lang,
  options: Readonly<{ exportHref?: string }> = {},
) => {
  const t = accountText[lang]
  return html`<p>${t.deleteAccountNote}</p>
    ${
      options.exportHref === undefined
        ? ''
        : html`<p>
            ${t.exportFirst}
            <a href="${options.exportHref}">${t.exportFirstLink}</a>
          </p>`
    }
    <form method="post" action="/account/delete">
      <label for="leave-confirm">${t.deleteAccountConfirm}</label>
      <input
        class="text-input"
        id="leave-confirm"
        name="confirm"
        autocomplete="off"
        required
        aria-describedby="leave-confirm-note"
      />
      <p class="field-note" id="leave-confirm-note">
        ${t.deleteAccountLogin(html`<code>${login}</code>`)}
      </p>
      <button class="button-danger" type="submit">${t.deleteAccount}</button>
    </form>`
}

export const accountMismatchBody = (lang: Lang) =>
  html`<h1>${accountText[lang].deleteAccountFailedTitle}</h1>
    <p class="notice-danger">${accountText[lang].deleteAccountMismatch}</p>
    <p><a href="/settings">${accountText[lang].backToSettings}</a></p>`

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

/** Page titles of the deck pages, for renderPage. */
export const deckTitles = (lang: Lang) => deckText[lang]

export const notFoundBody = (lang: Lang) =>
  html`<h1>${deckText[lang].notFound}</h1>
    <p><a href="/my/slides">${deckText[lang].decks}</a></p>`

export const deletionMismatchBody = (deck: string, lang: Lang) =>
  html`<h1>${deckText[lang].deleteFailedTitle}</h1>
    <p class="notice-danger">${deckText[lang].deleteMismatch}</p>
    <p><a href="/my/slides/${deck}">${deckText[lang].backToDeck}</a></p>`
