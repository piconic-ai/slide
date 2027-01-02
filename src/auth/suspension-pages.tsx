/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import type { Context } from 'hono'
import { langOf } from '../site/lang'
import { servicePage } from '../site/service-page'
import { accountDeletion, logoutForm } from '../decks/account-forms'
import type { Suspension } from '../publication/suspension'
import { messages } from '../site/i18n'
import { CONTACT_ADDRESS } from '../site/legal-paths'
import { SHELL_SOURCES } from '../site/shell'
import { FrameHelpLink } from '@/components/FrameHelpLink'

export const SUSPENSION_PAGE_POLICY = `default-src 'none'; ${SHELL_SOURCES}; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`

const text = messages({
  ja: {
    title: 'アカウントは停止中です',
    reason: '停止の理由',
    time: '停止した日時',
    contact: 'お問い合わせ',
    leave: '退会する',
  },
  en: {
    title: 'Your account is suspended',
    reason: 'Reason for suspension',
    time: 'Suspended at',
    contact: 'Contact us',
    leave: 'Delete account',
  },
})

/** Only the owner's notice is shown; the operator's identity is never rendered. */
export function suspensionPage(
  c: Context,
  login: string,
  suspension: Pick<Suspension, 'reason' | 'suspendedAt'>,
) {
  const lang = langOf(c)
  const t = text[lang]
  const date = new Date(suspension.suspendedAt * 1000)
  const time = new Intl.DateTimeFormat(lang === 'ja' ? 'ja-JP' : 'en-US', {
    timeZone: 'Asia/Tokyo',
    dateStyle: 'medium',
    timeStyle: 'long',
  }).format(date)
  return servicePage(
    c,
    t.title,
    <>
      <h1>{t.title}</h1>
      <h2>{t.reason}</h2>
      <p class="notice-danger preserve-lines">{suspension.reason}</p>
      <p>
        {t.time}: <time datetime={date.toISOString()}>{time}</time>
      </p>
      <p>
        <a href={routeOf('GET /contact')}>{t.contact}</a>: {CONTACT_ADDRESS}
      </p>
      <FrameHelpLink place="suspended" lang={lang} /> {logoutForm(lang)}
      <h2 class="danger-title">{t.leave}</h2>
      {accountDeletion(login, lang)}
    </>,
    'narrow',
    { account: 'none' },
  )
}
