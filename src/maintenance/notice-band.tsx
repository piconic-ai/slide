/** @jsxImportSource hono/jsx */
import type { Lang } from '../site/i18n'
import { formatJst } from './maintenance-text'
import type { MaintenanceNotice } from './notice'
import { maintenanceBandCss } from './notice-band-style'
import { formatUntil } from './switch'

/** The response middleware inserts the notice before the shared header. */
export const HEADER_MARKER = '<header class="site-header">'

export function maintenanceBand(
  notice: MaintenanceNotice,
  lang: Lang,
  helpPath: string,
  stylesheet: 'inline' | 'shared' = 'inline',
) {
  const moment = (seconds: number) => (
    <time datetime={formatUntil(seconds)}>{formatJst(seconds, lang)}</time>
  )
  return (
    <>
      {stylesheet === 'inline' && <style>{maintenanceBandCss}</style>}
      <div class="maintenance-band" role="status">
        <p>
          {lang === 'ja' ? (
            <>
              {moment(notice.startsAt)}から{moment(notice.endsAt)}
              まで(日本時間)、メンテナンスのためサービスを止めます。
            </>
          ) : (
            <>
              We will stop the service for maintenance from{' '}
              {moment(notice.startsAt)} to {moment(notice.endsAt)}.
            </>
          )}
        </p>
        <a href={helpPath}>
          {lang === 'ja' ? '詳しくはヘルプへ' : 'Details in the Help'}
        </a>
      </div>
    </>
  )
}
