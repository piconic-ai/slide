import { html } from 'hono/html'
import { defineArticle } from '../../article'

export default defineArticle({
  order: 65,
  form: 'howto',
  related: ['community/link-gathering', 'community/link-rules'],
  ja: {
    title: '回に外部のスライドを足す',
    lead: () =>
      html`コミュニティの管理者は、ほかのサイトで公開されたスライドの URL
      と題名を登録して、回のページに載せられます。`,
    body: () =>
      html`<ol>
          <li>
            管理するコミュニティの「リンク」タブか、回のページの「外部のスライド」見出しの横で「外部のスライドを足す」を押します。
          </li>
          <li>
            「回の URL」に、コミュニティの紐づけ用リンクに合う開催ページの URL
            を入れます。回のページから開くと、その URL が入っています。
          </li>
          <li>
            「スライドの
            URL」と「題名」を入れます。「発表者名」は任意です。発表者本人がこの発表を告知した投稿があれば、その投稿の
            URL も入れられます。
          </li>
          <li>
            Speaker Deck の資料を回のページで見られるようにするには、Speaker
            Deck の「Share」から「Copy iframe
            code」を選び、コピーしたコードを埋め込みコードの欄に貼ります。
          </li>
          <li>
            「外部のスライドを足す」を押して保存します。回のページから追加したときは、その回に戻ります。
          </li>
        </ol>
        <p>
          投稿の URL を保存すると、資料の行に「発表者の投稿を見る
          ↗」が表示されます。後から変えるには資料を編集し、新しい投稿の URL
          を入れて保存します。空欄にして保存すると投稿へのリンクを外せます。
        </p>
        <h2>エージェントに追加や訂正を頼む</h2>
        <p>
          掲載した資料のリンクが間違っていたときは、回ページの
          URL、現在のスライド URL、正しいスライド URL
          をエージェントに渡して訂正を頼めます。Speaker Deck
          の資料なら、新しい資料のプレイヤー URL も一緒に渡せます。
        </p>
        <p>
          掲載済みの資料にも、回の URL、資料の URL、発表者本人の投稿 URL
          をエージェントに渡すと、告知投稿の追加を頼めます。別の投稿への差し替えや、告知投稿のリンクだけを外すこともできます。
        </p>
        <p>
          エージェントに回のページの URL
          と資料の一覧を渡し、配布元の題名で載せるよう頼みます。掲載後も、回の
          URL
          を添えて、各資料の題名を配布元に合わせて直すよう頼めます。発表者名、プレイヤー、掲載順、通報は引き継がれます。題名を確認できない資料があれば、エージェントからお知らせします。
        </p>
        <h2>掲載を手直しする</h2>
        <p>
          回のページかコミュニティの「リンク」タブで、該当する資料の「⋯」を開きます。「編集」でスライドの
          URL、題名、発表者名を直せます。Speaker Deck の URL
          を入力すると埋め込みコード欄が表示されます。別の資料に差し替えてその場で再生できるようにするには、新しい資料のコードを貼って保存します。「削除」では題名を確認して、この回から掲載を外せます。コミュニティには各回の先頭3本が表示され、残りは「リンクページですべて見る」から開けます。
        </p>
        <h2>回のページで見る</h2>
        <p>
          Docswell の資料では、対応する公開 URL
          から「ここで見る」が使えます。Speaker Deck
          の資料では、埋め込みコードを登録すると使えます。「ここで見る」を押したときに、ブラウザがそのサービスに接続し、資料の下にプレイヤーが開きます。独自
          HTML
          の資料は、配布元の埋め込みプレイヤーがあればそれを使い、なければ簡易ビューアーで開きます。枠の中で資料を操作できます。ページ番号に対応する資料は前後のボタンでもめくれます。表示できないときは「配布元を開く」を選んでください。
        </p>
        <h2>自分の発表資料の掲載を外してほしいとき</h2>
        <p>
          <a href="/contact">お問い合わせ</a>から運営に、回のページと資料の URL
          を添えてご連絡ください。ログインしている方は、資料の行の「⋯」（そのほかの操作）を開き、「通報する」から理由を選んで知らせることもできます。
        </p>`,
  },
  en: {
    title: 'Add an external slide to a gathering',
    lead: () =>
      html`Community admins can list slides hosted on another site by adding
      their URL and title to a gathering.`,
    body: () =>
      html`<ol>
          <li>
            Choose “Add an external slide” on your community’s “Links” tab or
            beside the “External slides” heading on the gathering’s page.
          </li>
          <li>
            In “Gathering URL”, enter the event page’s address. It must match
            one of the links your community uses to gather talks. If you opened
            the form from the gathering’s page, this field is already filled in.
          </li>
          <li>
            Enter the “Slide URL” and “Title”. “Presenter” is optional. You can
            also add a link to the presenter’s own post announcing the talk.
          </li>
          <li>
            To let readers view Speaker Deck slides on the gathering’s page,
            open “Share” on Speaker Deck, choose “Copy iframe code”, and paste
            the code into the embed code field.
          </li>
          <li>
            Choose “Add an external slide” to save. If you started on the
            gathering’s page, you return there.
          </li>
        </ol>
        <p>
          When you save a post URL, readers can open the presenter’s post from
          the slide’s row. To change the link later, edit the slide and replace
          the URL. Clear the field and save to remove the link.
        </p>
        <h2>Correct or remove a listed slide</h2>
        <p>
          On the gathering page or the community’s Links tab, open the slide’s
          “⋯” menu. Choose “Edit” to correct the slide URL, title, or presenter.
          Entering a Speaker Deck URL shows the embed code field. If you switch
          to another Speaker Deck slide, paste its own code to give readers an
          inline player. Choose “Delete” to review the title and remove the
          listing. Each gathering shows its first three external slides on the
          community page. Choose “View all on the gathering page” to see the
          rest.
        </p>
        <h2>Ask an agent to add or correct slides</h2>
        <p>
          To correct a listed slide link, give your agent the gathering page
          URL, the current slide URL, and the corrected URL. For a Speaker Deck
          slide, you can also provide the new slide’s player URL.
        </p>
        <p>
          To add an announcement to an existing listing, give the agent the
          gathering URL, the slide URL, and the presenter’s post URL. You can
          also ask it to replace the post or remove just that link.
        </p>
        <p>
          Give your agent the gathering page URL and a list of slide links. Ask
          it to add each slide under the title on its source page. To fix
          existing titles, give it the gathering page URL and ask it to check
          the titles against their sources. The presenter, player, listing
          order, and reports stay with each slide. The agent tells you which
          titles it could not verify.
        </p>
        <h2>View slides on the gathering’s page</h2>
        <p>
          A supported public Docswell URL enables “View here”. For Speaker Deck,
          the button appears when you add the embed code. When a reader chooses
          “View here”, their browser connects to that service and opens its
          player below the slide’s title. For custom HTML slides, the gathering
          uses the provider’s embedded player when available. Otherwise, the
          simple viewer opens the original slides. Use the controls inside the
          slides, or the previous and next buttons for decks with numbered page
          URLs. Choose “Open original” if the site blocks embedding.
        </p>
        <h2>How to request removal of your slides</h2>
        <p>
          Use the <a href="/contact">contact page</a> to send the operator the
          gathering’s page URL and the slide URL. If you are signed in, you can
          also open “⋯” (More actions) beside the slide, choose “Report”, and
          select a reason.
        </p>`,
  },
})
