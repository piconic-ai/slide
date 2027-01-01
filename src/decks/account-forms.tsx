/** @jsxImportSource hono/jsx */
import { PageField } from '@/components/ui/field/server'
import { fieldState } from '../site/field'
import { PageInput } from '@/components/ui/input/server'
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import type { Lang } from '../site/i18n'
import { accountTitles } from './pages'

export const logoutForm = (lang: Lang) => (
  <form method="post" action={routeOf('POST /auth/logout')}>
    <PageButton variant="outline">{accountTitles(lang).logout}</PageButton>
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
        <PageField
          id="leave-confirm"
          label={t.deleteAccountConfirm}
          note={
            lang === 'ja' ? (
              <>
                あなたのハンドルは <code>{login}</code> です。
              </>
            ) : (
              <>
                Your handle is <code>{login}</code>.
              </>
            )
          }
        >
          <PageInput
            {...fieldState('leave-confirm', { note: true })}
            name="confirm"
            autocomplete="off"
            required
          />
        </PageField>
        <PageButton variant="destructive" type="submit">
          {t.deleteAccount}
        </PageButton>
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
      <a class="back-link" href={routeOf('GET /settings/account')}>
        {t.backToSettings}
      </a>
    </>
  )
}
