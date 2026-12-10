/** @jsxImportSource hono/jsx */
import { alertLabel, stateLabel, type AlertState } from '../alerts/notice-text'
import { NotConfigured } from '@/components/NotConfigured'
import { operatorFrame } from './operator-frame'
import { TimeTag } from '@/components/TimeTag'

/** An alert as the operations page lists it. */
export type RecentAlert = Readonly<{
  kind: string
  count: number
  /** Which phase maintenance was told as; null for any other kind. */
  phase: string | null
  /** When it was raised, in seconds. */
  raisedAt: number
  state: AlertState
}>

/** Where the steps to set the webhook are (D-08, F39-AC11). */
export const WEBHOOK_STEPS = 'docs/dev/deploy.md#通知と監視作業-m'

/**
 * What the frame shows: whether the Discord webhook can be used, and the
 * newest alerts. With no usable webhook the frame says so, whatever else the
 * service does (D-08).
 */
export type AlertsFrameView = Readonly<{
  kind: 'ready' | 'not_configured'
  recent: readonly RecentAlert[]
}>

const row = (alert: RecentAlert) => {
  const label = alertLabel(alert.kind, alert.count, alert.phase)
  return (
    <tr>
      <td>
        <span class="cell-label">日時</span>
        <TimeTag seconds={alert.raisedAt} />
      </td>
      <td>
        <span class="cell-label">種類</span>
        {label.title}
      </td>
      <td>
        <span class="cell-label">件数</span>
        {label.count}
      </td>
      <td>
        <span class="cell-label">状態</span>
        {stateLabel(alert.state)}
      </td>
    </tr>
  )
}

const list = (recent: readonly RecentAlert[]) =>
  recent.length === 0 ? (
    <p>通知はまだありません。</p>
  ) : (
    <div class="table-scroll">
      <table class="data-table" aria-label="直近の通知">
        <thead>
          <tr>
            <th scope="col">日時</th>
            <th scope="col">種類</th>
            <th scope="col">件数</th>
            <th scope="col">状態</th>
          </tr>
        </thead>
        <tbody>{recent.map(row)}</tbody>
      </table>
    </div>
  )

/** The frame "通知" of the operations page (02-PAGES 16.5). */
export const alertsFrame = (view: AlertsFrameView) =>
  operatorFrame(
    { id: 'alerts', heading: '通知' },
    <>
      {view.kind === 'not_configured' ? (
        <NotConfigured missing={['DISCORD_WEBHOOK_URL']} doc={WEBHOOK_STEPS} />
      ) : (
        <p>すぐ知らせる通知の送り先(Discord)は、設定されています。</p>
      )}
      {list(view.recent)}
    </>,
  )
