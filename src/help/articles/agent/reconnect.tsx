/** @jsxImportSource hono/jsx */
import { defineArticle } from '../../article'

export default defineArticle({
  order: 60,
  form: 'howto',
  related: ['agent/export-with-agent', 'agent/connect', 'agent/revoke'],
  ja: {
    title: 'エージェントに操作を追加で許可する',
    lead: () => (
      <>
        追加の権限が必要な操作を頼んだときは、対応するエージェントの案内に従って会話から許可できます。
      </>
    ),
    body: () => (
      <>
        <ol>
          <li>エージェントから許可画面を開き、名前と戻り先を確認します。</li>
          <li>
            「今回、追加で許可する操作」を確認します。スライドの公開を頼んだ場合は「スライドを公開する、公開を止めて下書きに戻す」と表示されます。たとえば書き出しなら「自分のスライド、記事、付箋(自分のメモ)を読み、取り出す」、コミュニティの資料を扱うなら「管理者またはモデレーターを務めるコミュニティの外部スライドを追加し、資料
            URL・題名・告知投稿の URL を直し、掲載を外す」と表示されます。
          </li>
          <li>
            「許可する」を押して会話に戻ります。元の操作が再開されなければ、もう一度頼んでください。「許可しない」を選んでも、これまでの操作は引き続き使えます。
          </li>
        </ol>
        <h2>許可画面が開かないとき</h2>
        <p>
          エージェントで要求する権限を選べる場合は、登録済みの接続で必要な権限を選び、認可してください。選べない場合は、追加の許可に対応したバージョンか、対応するエージェントを使ってください。新しい道具が一覧に見えない場合は、エージェント側で道具の一覧を更新してください。
        </p>
      </>
    ),
  },
  en: {
    title: 'Allow an additional agent permission',
    lead: () => (
      <>
        When an action needs an additional permission, supported agents let you
        approve it from the conversation.
      </>
    ),
    body: () => (
      <>
        <ol>
          <li>
            Open the permission screen from your agent. Check its name and
            return address.
          </li>
          <li>
            Review “Additional permissions requested”. For slide publication,
            look for “Publish slides and return them to draft”. For an export,
            look for “Read and export your slides, articles and sticky notes
            (your personal memos)”. Community tools request “Add external
            slides, edit their URLs, titles and announcement links, and remove
            them from communities you administer or moderate”.
          </li>
          <li>
            Choose “Allow” and return to the conversation. If the agent does not
            resume the action, ask again. Choosing “Don’t allow” keeps your
            previous permissions.
          </li>
        </ol>
        <h2>If the permission screen does not open</h2>
        <p>
          If your agent lets you choose permissions, select the permission you
          need and reconnect from the existing entry in your agent. Otherwise,
          use a version or an agent that supports additional permission
          requests. If a new tool is missing from the list, refresh the tool
          list in your agent.
        </p>
      </>
    ),
  },
})
