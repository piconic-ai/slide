/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import type { Lang } from '../site/i18n'
import { accountTitles } from './pages'

export const logoutForm = (lang: Lang) => (
  <form method="post" action={routeOf('POST /auth/logout')}>
    <button class="button-secondary">{accountTitles(lang).logout}</button>
  </form>
)

/** Confirm the owner's handle before removing their data. */
export const accountDeletion = (
  login: string,
  lang: Lang,
  options: Readonly<{ exportHref?: string }> = {},
) => {
  const t = accountTitles(lang)
  return (
    <>
      <p>{t.deleteAccountNote}</p>
      {options.exportHref !== undefined && (
        <p>
          {t.exportFirst} <a href={options.exportHref}>{t.exportFirstLink}</a>
        </p>
      )}
      <form method="post" action={routeOf('POST /account/delete')}>
        <label for="leave-confirm">{t.deleteAccountConfirm}</label>
        <input
          class="text-input"
          id="leave-confirm"
          name="confirm"
          autocomplete="off"
          required
          aria-describedby="leave-confirm-note"
        />
        <p class="field-note" id="leave-confirm-note">
          {lang === 'ja' ? (
            <>
              あなたのハンドルは <code>{login}</code> です。
            </>
          ) : (
            <>
              Your handle is <code>{login}</code>.
            </>
          )}
        </p>
        <button class="button-danger" type="submit">
          {t.deleteAccount}
        </button>
      </form>
    </>
  )
}

export const accountMismatchBody = (lang: Lang) => {
  const t = accountTitles(lang)
  return (
    <>
      <h1>{t.deleteAccountFailedTitle}</h1>
      <Notice tone="danger">{t.deleteAccountMismatch}</Notice>
      <p>
        <a href={routeOf('GET /settings')}>{t.backToSettings}</a>
      </p>
    </>
  )
}
