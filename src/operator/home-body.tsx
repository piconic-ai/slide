/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import type { Child } from 'hono/jsx'
import type { OperatorHomeView } from './pages'
import { REMOVAL_REASON_MAX } from '../profile/picture-removal'
import { TAKEDOWN_REASON_MAX } from '../publication/takedown'
import type { ReportReason } from '../reports/report'
import type { ReportedSlide } from '../reports/store'
import type { Invite } from '../auth/invites-store'
import type { HiddenDeck, SuspendedAccount } from './store'
import { authorshipSection } from './authorship-section'
import { OperatorNav } from '@/components/OperatorNav'
import { isoOf } from './operator-time'
import { operatorCommunitiesSection } from '../communities/operator-page'
import { stoppedFeedsSection } from '../feeds/operator-page'

const cell = (label: string, value: Child) => (
  <td>
    <span class="cell-label">{label}</span>
    {value}
  </td>
)

const reportReasonLabel = {
  nuisance: '迷惑行為',
  rights: '権利侵害',
  other: 'その他',
} satisfies Record<ReportReason, string>

const reportedRow = (slide: ReportedSlide) => (
  <tr>
    {cell(
      'スライド',
      'talkId' in slide ? (
        <>
          外部のスライド #{slide.talkId}
          <br />
          {slide.title}
          <br />
          {slide.url}
        </>
      ) : (
        <code>
          @{slide.handle}/{slide.slug}
        </code>
      ),
    )}
    {cell('人数', String(slide.reporters))}
    {cell(
      '通報',
      slide.reports.map((report) => (
        <div>
          {reportReasonLabel[report.reason]} {report.note}{' '}
          {isoOf(report.updatedAt)}
        </div>
      )),
    )}
    {cell('最後の通報', isoOf(slide.lastReportedAt))}
  </tr>
)

const hiddenRow = (deck: HiddenDeck) => (
  <tr>
    {cell(
      'スライド',
      <code>
        @{deck.handle}/{deck.slug}
      </code>,
    )}
    {cell('理由', deck.takedown.reason)}
    {cell('日時', isoOf(deck.takedown.hiddenAt))}
    {cell('操作者', deck.takedown.operator)}
    <td>
      <form method="post" action={`/takedowns/${deck.deckId}/release`}>
        <PageButton variant="outline">解除する</PageButton>
      </form>
    </td>
  </tr>
)

const suspendedRow = (account: SuspendedAccount) => (
  <tr>
    {cell(
      'アカウント',
      account.handle === null
        ? `退会済み（ID: ${account.userId}）`
        : `@${account.handle}`,
    )}
    {cell('停止の理由', account.suspension.reason)}
    {cell('停止日時', isoOf(account.suspension.suspendedAt))}
    {cell('停止した人', account.suspension.operator)}
    <td>
      <form method="post" action={`/suspensions/${account.userId}/release`}>
        <PageButton variant="outline">停止を解除する</PageButton>
      </form>
    </td>
  </tr>
)

const suspensionSections = (suspended: readonly SuspendedAccount[]) => (
  <>
    <h2>アカウントを停止する</h2>
    <form method="post" action="/suspensions">
      <p>
        <label for="suspension-target">
          アカウント名、またはプロフィール URL
        </label>
        <input
          class="text-input"
          id="suspension-target"
          name="target"
          type="text"
          required
        />
      </p>
      <p>
        <label for="suspension-reason">停止の理由</label>
        <textarea
          class="text-input"
          id="suspension-reason"
          name="reason"
          rows={3}
          maxlength={TAKEDOWN_REASON_MAX}
          required
        ></textarea>
      </p>
      <PageButton variant="outline">アカウントを停止する</PageButton>
    </form>
    <h2>停止中のアカウント（{suspended.length} 件）</h2>
    <table class="data-table">
      <tr>
        <th>アカウント</th>
        <th>停止の理由</th>
        <th>停止日時</th>
        <th>停止した人</th>
        <th></th>
      </tr>
      {suspended.length ? (
        suspended.map(suspendedRow)
      ) : (
        <tr>
          <td colspan={5}>停止中のアカウントはありません。</td>
        </tr>
      )}
    </table>
  </>
)

const pictureSection = () => (
  <>
    <h2>プロフィール画像を外す</h2>
    <p>
      その人がアップロードしたプロフィール画像を外します。外すと、Gravatar
      の画像があればそれ、なければ頭文字が出ます。外した人、理由、日時は記録に残ります。
    </p>
    <form method="post" action="/pictures/remove">
      <p>
        <label for="picture-target">アカウント名、またはプロフィール URL</label>
        <input
          class="text-input"
          id="picture-target"
          name="target"
          type="text"
          required
        />
      </p>
      <p>
        <label for="picture-reason">外す理由</label>
        <textarea
          class="text-input"
          id="picture-reason"
          name="reason"
          rows={3}
          maxlength={REMOVAL_REASON_MAX}
          required
        ></textarea>
      </p>
      <PageButton variant="outline">プロフィール画像を外す</PageButton>
    </form>
  </>
)

const inviteRow = (invite: Invite) => (
  <tr>
    {cell('メールアドレス', invite.email)}
    {cell('招待した日時', isoOf(invite.invitedAt))}
    {cell('招待した人', invite.invitedBy)}
    <td>
      <form method="post" action="/invites/remove">
        <input type="hidden" name="email" value={invite.email} />
        <PageButton variant="outline">外す</PageButton>
      </form>
    </td>
  </tr>
)

const inviteSections = (invites: readonly Invite[]) => (
  <>
    <h2>招待するメールアドレス</h2>
    <p>
      ここに載っているメールアドレスだけが、ログインできます。外すと、その人のログイン済みの状態は次の操作で切れます。公開済みのスライドは残ります。
    </p>
    <form method="post" action="/invites">
      <p>
        <label for="invite-email">メールアドレス</label>
        <input
          class="text-input"
          id="invite-email"
          name="email"
          type="email"
          required
          maxlength={254}
        />
      </p>
      <PageButton variant="outline">招待する</PageButton>
    </form>
    <h2>招待している人（{invites.length} 件）</h2>
    <table class="data-table">
      <tr>
        <th>メールアドレス</th>
        <th>招待した日時</th>
        <th>招待した人</th>
        <th></th>
      </tr>
      {invites.length ? (
        invites.map(inviteRow)
      ) : (
        <tr>
          <td colspan={4}>招待している人はいません。</td>
        </tr>
      )}
    </table>
  </>
)

const pager = (view: OperatorHomeView) =>
  view.pages <= 1 ? (
    ''
  ) : (
    <nav aria-label="非表示にしているスライドのページ">
      <p>
        {view.page} / {view.pages} ページ
        {view.page > 1 ? (
          <a href={`/?page=${view.page - 1}`}>新しいほうへ</a>
        ) : (
          ''
        )}
        {view.page < view.pages ? (
          <a href={`/?page=${view.page + 1}`}>古いほうへ</a>
        ) : (
          ''
        )}
      </p>
    </nav>
  )

/** The operator's page: hide a deck, and the decks hidden now. */
export const operatorHomeBody = (
  view: OperatorHomeView,
  notice: { style: string; message: string } | null,
) => (
  <>
    <OperatorNav current="/" />
    <h1>運営</h1>
    <p>{view.operator.email} として操作しています。</p>
    {notice ? (
      <p class={notice.style} role="status">
        {notice.message}
      </p>
    ) : (
      ''
    )}
    <h2>スライドを非表示にする</h2>
    <p>
      非表示にすると、共有
      URL、配信、表紙、一覧のすべてで読めなくなります。作者も開けません。作者の管理画面には、非表示にしたことと、ここに書いた理由が出ます。
    </p>
    <form method="post" action="/takedowns">
      <p>
        <label for="target">共有 URL、または @handle/slug</label>
        <input
          class="text-input"
          id="target"
          name="target"
          type="text"
          required
        />
      </p>
      <p>
        <label for="reason">理由（作者に見えます）</label>
        <textarea
          class="text-input"
          id="reason"
          name="reason"
          rows={3}
          maxlength={TAKEDOWN_REASON_MAX}
          required
        ></textarea>
      </p>
      <PageButton variant="outline">非表示にする</PageButton>
    </form>
    <h2>外部のスライドを非表示にする</h2>
    <form method="post" action="/external-talks/hide">
      <p>
        <label for="external-talk-id">外部のスライドの番号</label>
        <input
          class="text-input"
          id="external-talk-id"
          name="talkId"
          type="text"
          inputmode="numeric"
          pattern="[1-9][0-9]*"
          required
        />
      </p>
      <PageButton variant="outline">外部のスライドを非表示にする</PageButton>
    </form>
    {authorshipSection(view.disputes)}
    <h2>通報されたスライド（{view.reported.length} 件）</h2>
    <table class="data-table">
      <tr>
        <th>スライド</th>
        <th>人数</th>
        <th>通報</th>
        <th>最後の通報</th>
      </tr>
      {view.reported.length ? (
        view.reported.map(reportedRow)
      ) : (
        <tr>
          <td colspan={4}>通報されたスライドはありません。</td>
        </tr>
      )}
    </table>
    <h2>非表示にしているスライド（{view.total} 件）</h2>
    <table class="data-table">
      <tr>
        <th>スライド</th>
        <th>理由</th>
        <th>日時</th>
        <th>操作者</th>
        <th></th>
      </tr>
      {view.hidden.length ? (
        view.hidden.map(hiddenRow)
      ) : (
        <tr>
          <td colspan={5}>非表示にしているスライドはありません。</td>
        </tr>
      )}
    </table>
    {pager(view)} {suspensionSections(view.suspended)} {pictureSection()}
    {operatorCommunitiesSection(view.communities ?? [])}
    {stoppedFeedsSection(view.stoppedFeeds ?? [])}
    {inviteSections(view.invites)}
  </>
)
