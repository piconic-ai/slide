import { TAKEDOWN_REASON_MAX } from '../publication/takedown'
import type { AuthorshipDispute } from './authorship-store'
import type { ReportedSlide } from '../reports/store'
import type { Invite } from '../auth/invites-store'
import type { Operator } from './access'
import type { HiddenDeck, SuspendedAccount } from './store'
import { operatorDocument } from './operator-document'
import type { OperatorCommunity } from '../communities/admin-store'
import type { StoppedFeed } from '../feeds/store'
import { operatorHomeBody } from './home-body'

/** No script, no image, and no framing: the pages are plain forms. */
export const OPERATOR_PAGE_POLICY =
  "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"

const resultText = {
  dispute_decided: '申し立ての判断を保存しました。',
  dispute_unavailable:
    'この申し立ては処理済みか、対象の登録が削除されています。',
  hidden: '非表示にしました。',
  released: '非表示を解除しました。',
  suspended: 'アカウントを停止しました。',
  suspension_released: 'アカウントの停止を解除しました。',
  picture_removed:
    'アップロードしたプロフィール画像を外しました。その人のプロフィール画像は、Gravatar の画像か頭文字に戻ります。',
  no_picture:
    'その人は、プロフィール画像をアップロードしていません。変更していません。',
  invited: '招待の一覧に足しました。',
  invite_removed: '招待の一覧から外しました。',
  invalid_email: 'メールアドレスの形式が正しくありません。',
  unchanged: 'すでにその状態です。変更していません。',
  invalid_target:
    '対象を特定できませんでした。スライドは共有 URL または @handle/slug、アカウントは @handle またはプロフィール URL で入力してください。',
  invalid_reason: `理由を 1〜${TAKEDOWN_REASON_MAX} 文字で入力してください。`,
  external_not_found: '指定した番号の外部のスライドが見つかりませんでした。',
  not_found: '対象のスライドまたはアカウントは見つかりませんでした。',
  community_admin_added: '管理者を足しました。',
  community_admin_already:
    'その人は、すでにそのコミュニティの管理者です。変更していません。',
  community_admin_removed: '管理者から外しました。',
  community_admin_last:
    '最後の管理者は外せません。先に新しい人を管理者に足してください。',
  community_person_unknown:
    'その人が見つからないか、そのコミュニティの管理者ではありません。',
  community_renamed: 'コミュニティのハンドルを変えました。',
  community_handle_taken: 'そのハンドルは、すでに使われています。',
  community_handle_held:
    'そのハンドルは、手放されてから 90 日の間は選べません。',
  community_handle_invalid: '新しいハンドルの形が正しくないか、予約語です。',
  community_deleted: 'コミュニティを削除しました。',
  community_not_found: 'そのハンドルのコミュニティは見つかりませんでした。',
  community_confirm_mismatch:
    '確認のハンドルが一致しません。削除していません。',
  feed_resumed: '配信を再開しました。次の定期の実行で読みます。',
  feed_not_stopped: 'その配信は止まっていません。',
} as const
export type OperatorResultMessage = keyof typeof resultText

/** Bands for a result. The paragraph keeps `role="status"`. */
const resultNotice = {
  dispute_decided: 'notice-success',
  dispute_unavailable: 'notice-warning',
  hidden: 'notice-success',
  released: 'notice-success',
  suspended: 'notice-success',
  suspension_released: 'notice-success',
  picture_removed: 'notice-success',
  no_picture: 'notice-warning',
  invited: 'notice-success',
  invite_removed: 'notice-success',
  invalid_email: 'notice-danger',
  unchanged: 'notice-warning',
  invalid_target: 'notice-danger',
  invalid_reason: 'notice-danger',
  external_not_found: 'notice-danger',
  not_found: 'notice-danger',
  community_admin_added: 'notice-success',
  community_admin_already: 'notice-warning',
  community_admin_removed: 'notice-success',
  community_admin_last: 'notice-danger',
  community_person_unknown: 'notice-danger',
  community_renamed: 'notice-success',
  community_handle_taken: 'notice-danger',
  community_handle_held: 'notice-danger',
  community_handle_invalid: 'notice-danger',
  community_deleted: 'notice-success',
  community_not_found: 'notice-danger',
  community_confirm_mismatch: 'notice-danger',
  feed_resumed: 'notice-success',
  feed_not_stopped: 'notice-danger',
} as const satisfies Record<OperatorResultMessage, string>

export function parseOperatorResult(
  value: string | undefined,
): OperatorResultMessage | null {
  return value !== undefined && Object.hasOwn(resultText, value)
    ? (value as OperatorResultMessage)
    : null
}

export type OperatorHomeView = Readonly<{
  operator: Operator
  disputes: readonly AuthorshipDispute[]
  reported: readonly ReportedSlide[]
  hidden: readonly HiddenDeck[]
  suspended: readonly SuspendedAccount[]
  invites: readonly Invite[]
  total: number
  page: number
  pages: number
  result: OperatorResultMessage | null
  /** The communities and the operations on them. */
  communities?: readonly OperatorCommunity[]
  /** The Luma feeds that stopped after failures. */
  stoppedFeeds?: readonly StoppedFeed[]
}>

export const operatorHome = (view: OperatorHomeView) =>
  operatorDocument(
    '運営',
    operatorHomeBody(
      view,
      view.result
        ? { style: resultNotice[view.result], message: resultText[view.result] }
        : null,
    ),
  )
