/** @jsxImportSource hono/jsx */
import { defineArticle } from '../../article'

export default defineArticle({
  order: 65,
  form: 'howto',
  related: ['community/link-gathering', 'community/link-rules'],
  ja: {
    title: '回に外部のスライドを足す',
    lead: () => (
      <>
        コミュニティの管理者とモデレーターは、ほかのサイトで公開されたスライドの
        URL と題名を登録して、回のページに載せられます。
      </>
    ),
    body: () => (
      <>
        <ol>
          <li>
            「スライドを足す」を押します。担当するコミュニティのページでは名前の下に、回のページでは見出しの上にあります。まだスライドのない回には、コミュニティのページから足します。
          </li>
          <li>
            「回の URL」に、コミュニティの紐づけ用リンクに合う開催ページの URL
            を入れます。回のページから開くと、その URL が入っています。
          </li>
          <li>
            「スライドの URL」を入れます。slide.community
            の公開資料は題名と作者が表示されます。外部資料は「題名」を入れます。「発表者名」は任意です。発表者本人がこの発表を告知した投稿があれば、その投稿の
            URL も入れられます。
          </li>
          <li>
            「スライドを足す」を押して保存します。回のページから足したときはその回に、コミュニティのページから足したときは「リンク」タブに戻ります。
          </li>
        </ol>
        <p>
          投稿の URL
          を保存すると、資料のビューアーに「発表者の投稿」が表示されます。後から変えるには資料を編集し、新しい投稿の
          URL を入れて保存します。空欄にして保存すると投稿へのリンクを外せます。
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
          回のページで、該当する資料の「⋯」を開きます。「編集」でスライドの
          URL、題名、発表者名を直せます。「削除」では題名を確認して、この回から掲載を外せます。
        </p>
        <h2>資料を見る</h2>
        <p>
          コミュニティや回のページで表紙を押すと、簡易ビューアーが開きます。Speaker
          Deck や Docswell
          の資料は、ビューアー内のプレイヤーでページをめくれます。独自 HTML
          の資料も配信元が埋め込みに対応していれば閲覧できます。配信元で読むには「配信元で開く」を選びます。
        </p>
        <h2>自分の発表資料の掲載を外してほしいとき</h2>
        <p>
          <a href="/contact">お問い合わせ</a>から運営に、回のページと資料の URL
          を添えてご連絡ください。ログインしている方は、回のページで資料の「⋯」（そのほかの操作）を開き、「通報する」から理由を選んで知らせることもできます。
        </p>
      </>
    ),
  },
  en: {
    title: 'Add an external slide to a gathering',
    lead: () => (
      <>
        Community admins and moderators can list slides hosted on another site
        by adding their URL and title to a gathering.
      </>
    ),
    body: () => (
      <>
        <ol>
          <li>
            Choose “Add a slide” under the name on your community’s page, or
            above the heading on a gathering’s page. For a gathering that has no
            slides yet, start from the community’s page.
          </li>
          <li>
            In “Gathering URL”, enter the event page’s address. It must match
            one of the links your community uses to gather talks. If you opened
            the form on a gathering’s page, this field is already filled in.
          </li>
          <li>
            Enter the “Slide URL”. For a public slide.community deck the form
            shows its title and author. Enter the “Title” for external slides.
            “Presenter” is optional. You can also add a link to the presenter’s
            own post announcing the talk.
          </li>
          <li>
            Choose “Add a slide” to save. You return to the gathering’s page if
            you started there, and to the “Links” tab if you started on the
            community’s page.
          </li>
        </ol>
        <p>
          When you save a post URL, readers can open the presenter’s post from
          the slide’s viewer. To change the link later, edit the slide and
          replace the URL. Clear the field and save to remove the link.
        </p>
        <h2>Correct or remove a listed slide</h2>
        <p>
          On the gathering page, open the slide’s “⋯” menu. Choose “Edit” to
          correct the slide URL, title, or presenter. Choose “Delete” to review
          the title and remove the listing.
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
        <h2>View slides</h2>
        <p>
          Select a cover on the community or gathering page to open the slide
          viewer. Use the player to turn pages in Speaker Deck and Docswell
          presentations. You can also read custom HTML slides when the provider
          allows embedding. Choose “Open original” to read them on the
          provider’s site.
        </p>
        <h2>How to request removal of your slides</h2>
        <p>
          Use the <a href="/contact">contact page</a> to send the operator the
          gathering’s page URL and the slide URL. If you are signed in, you can
          also open “⋯” (More actions) of the slide on that page, choose
          “Report”, and select a reason.
        </p>
      </>
    ),
  },
})
