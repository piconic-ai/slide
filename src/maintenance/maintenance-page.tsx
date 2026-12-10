/** @jsxImportSource hono/jsx */
import { html } from 'hono/html'
import type { Child } from 'hono/jsx'
import { HELP_PATH } from '../help/paths'
import { legalPath } from '../site/legal-paths'
import { messages, type Lang } from '../site/i18n'
import { SiteFooter } from '@/components/SiteFooter'
import { SiteHeader } from '@/components/SiteHeader'
import { SERVICE_NAME } from '../site/service'
import { maintenanceStyle } from './maintenance-style'
import { formatJst, formatUtc, reasonSentence } from './maintenance-text'
import { formatUntil, type MaintenanceReason } from './switch'

/** What the page says: the expected end if one is ahead, and the reason if given. */
export type MaintenanceView = Readonly<{
  until: number | null
  reason: MaintenanceReason | null
}>

const text = messages({
  ja: {
    title: 'メンテナンス中です',
    message: 'しばらくしてから、もう一度アクセスしてください。',
    expected: (time: Child, utc: string) => (
      <>
        {time}(日本時間。{utc})ごろに終わる見込みです。
      </>
    ),
    readable: '読めるページ',
    help: 'ヘルプ',
    terms: '利用規約',
    privacy: 'プライバシーポリシー',
    contact: 'お問い合わせ',
  },
  en: {
    title: 'Under maintenance',
    message: 'Please come back in a little while.',
    expected: (time: Child, utc: string) => (
      <>
        We expect to be back around {time} ({utc}).
      </>
    ),
    readable: 'Pages you can still read',
    help: 'Help',
    terms: 'Terms of Service',
    privacy: 'Privacy Policy',
    contact: 'Contact',
  },
})

/**
 * The page of a stopped service (02-PAGES 14), in this order: the title, the
 * expected end, the reason, and the pages that are still readable (F38-AC9,
 * AC10, AC11, AC12). It reads nothing but what it is given, so it opens
 * while D1 is being restored. `url` is the page asked for, which the language
 * switcher reopens.
 */
export const maintenancePage = (
  view: MaintenanceView,
  lang: Lang,
  url: URL,
) => {
  const t = text[lang]
  const document = (
    <html lang={lang}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>
          {t.title} - {SERVICE_NAME}
        </title>
        <style>{maintenanceStyle}</style>
      </head>
      <body>
        <SiteHeader lang={lang} account="none" />
        <main>
          <h1>{t.title}</h1>
          <p>{t.message}</p>
          {view.until !== null && (
            <p>
              {t.expected(
                <time datetime={formatUntil(view.until)}>
                  {formatJst(view.until, lang)}
                </time>,
                formatUtc(view.until),
              )}
            </p>
          )}
          {view.reason !== null && <p>{reasonSentence(view.reason, lang)}</p>}
          <h2>{t.readable}</h2>
          <ul>
            <li>
              <a href={HELP_PATH}>{t.help}</a>
            </li>
            <li>
              <a href={legalPath('terms')}>{t.terms}</a>
            </li>
            <li>
              <a href={legalPath('privacy')}>{t.privacy}</a>
            </li>
            <li>
              <a href={legalPath('contact')}>{t.contact}</a>
            </li>
          </ul>
        </main>
        <SiteFooter lang={lang} url={url} routed={false} />
      </body>
    </html>
  )
  return html`<!doctype html>${document}`
}
