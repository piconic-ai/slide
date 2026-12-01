import { html } from 'hono/html'
import { defineArticle } from '../../article'

export default defineArticle({
  order: 60,
  form: 'howto',
  related: ['agent/export-with-agent', 'agent/connect', 'agent/revoke'],
  ja: {
    title: 'エージェントに操作を追加で許可する',
    lead: () =>
      html`許可済みの操作は、更新後も同じ接続で使えます。新しい権限が必要な操作を頼むと、対応するエージェントが許可を求めます。`,
    body: () =>
      html`<ol>
          <li>エージェントから許可画面を開き、名前と戻り先を確認します。</li>
          <li>
            「今回、追加で許可する操作」を確認します。たとえば書き出しなら「自分のスライドと記事を読み、取り出す」、コミュニティの資料を扱うなら「管理するコミュニティの外部スライドを追加し、題名と告知投稿の
            URL を直し、掲載を外す」と表示されます。
          </li>
          <li>
            「許可する」を押して会話に戻ります。元の操作が再開されなければ、もう一度頼んでください。「許可しない」を選んでも、これまでの操作は引き続き使えます。
          </li>
        </ol>
        <h2>許可画面が開かないとき</h2>
        <p>
          エージェント側で、登録済みの接続から認可をやり直してください。slide
          の設定で先に接続を取り消す必要はありません。新しい道具が一覧に見えない場合は、エージェント側で道具の一覧を更新してください。
        </p>`,
  },
  en: {
    title: 'Allow an additional agent permission',
    lead: () =>
      html`Your connection keeps its permissions after an update. When you ask
      for an action that needs another permission, supported agents prompt you
      to allow it.`,
    body: () =>
      html`<ol>
          <li>
            Open the permission screen from your agent. Check its name and
            return address.
          </li>
          <li>
            Review “Additional permissions requested”. For an export, look for
            “Read your slides and articles, and take them out”. Community tools
            request “Add external slides, edit their titles and announcement
            links, and remove them from communities you manage”.
          </li>
          <li>
            Choose “Allow” and return to the conversation. If the agent does not
            resume the action, ask again. Choosing “Don’t allow” keeps your
            previous permissions.
          </li>
        </ol>
        <h2>If the permission screen does not open</h2>
        <p>
          Reconnect using the existing connection in your agent. You can leave
          the connection in slide settings in place. If a new tool is missing
          from the list, refresh the tool list in your agent.
        </p>`,
  },
})
