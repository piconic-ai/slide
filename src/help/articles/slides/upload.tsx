/** @jsxImportSource hono/jsx */
import { defineArticle } from '../../article'
import { SERVICE_NAME } from '../../../site/service'

export default defineArticle({
  order: 10,
  form: 'howto',
  related: ['slides/accepted-files', 'slides/limits', 'slides/daily-limit'],
  ja: {
    title: 'スライドを置く',
    lead: () => <>ファイルか URL からスライドを公開できます。</>,
    body: (n) => (
      <>
        <p>
          <a href="/">トップページ</a>
          を開き、「スライドをここにドロップ」と書かれた枠を探します。
        </p>
        <img
          class="help-registration-image"
          src="/help-images/register-slides-ja.png"
          alt="登録画面。上にファイルを選ぶボタン、下に資料の URL 入力欄があります。"
        />
        {n.invitationOnly && (
          <p>
            招待されたメールアドレスで<a href="/help/start/sign-in">ログイン</a>
            してください。
          </p>
        )}
        <h2>手元のファイルを使う</h2>
        <ol>
          <li>枠の中の「HTML スライドを選ぶ（HTML・ZIP）」を押します。</li>
          <li>
            パソコンやスマートフォンに保存した HTML ファイルか ZIP
            ファイルを選びます。
          </li>
        </ol>
        <p>パソコンでは、ファイルをこの枠にドラッグしても登録できます。</p>
        <h2>別のサイトで公開したスライドを使う</h2>
        <ol>
          <li>スライドが載っているページを開き、その URL をコピーします。</li>
          <li>トップページの「資料の URL」に貼り付けます。</li>
          <li>
            「下書きに登録」を押します。ログイン前なら「ログインして続ける」を押します。
          </li>
        </ol>
        <p>
          ログインを求められたら、同じタブで {n.continueMinutes}{' '}
          分以内にログインします。選んだファイルや URL はそのまま使えます。
        </p>
        <h2>公開する</h2>
        <p>
          編集画面の「作者用プレビュー」で表示を確かめ、「公開する」を押します。共有
          URL を読者に渡せます。
        </p>
        <details>
          <summary>公開を止めるには</summary>
          <p>
            編集画面で「公開を止める」を押します。止めると、読者は開けなくなります。もう一度公開すると、同じ
            URL で開けます。
          </p>
        </details>
      </>
    ),
  },
  en: {
    title: 'Put up slides',
    lead: () => <>Publish slides from a file or a URL.</>,
    body: (n) => (
      <>
        <img
          class="help-registration-image"
          src="/help-images/register-slides-en.png"
          alt="The registration area has a file picker above the document URL field."
        />
        {n.invitationOnly ? (
          <p>
            {SERVICE_NAME} is invite-only for now. Only people whose email
            address the operators registered can sign in and put slides up.
            Someone who is not registered gets no sign-in code, so they cannot
            put slides up (see <a href="/help/start/sign-in">Sign in</a>).
          </p>
        ) : (
          <p>
            To put slides up, sign in and sign up (see{' '}
            <a href="/help/start/sign-in">Sign in</a>).
          </p>
        )}
        <h2>Upload an HTML or ZIP file</h2>
        <ol>
          <li>
            On the home page or “Your slides”, drop your file into the upload
            area or click “Choose slides (HTML or ZIP)”.
          </li>
          <li>
            If you are signed out, choose “Sign in to continue” in this tab.
            Sign in with the emailed code and return within {n.continueMinutes}{' '}
            minutes to register the selected file automatically.
          </li>
          <li>
            Check how the slides look. The initial title comes from the{' '}
            <code>&lt;title&gt;</code> in <code>index.html</code>. The last part
            of the share URL comes from the title or file name.
          </li>
        </ol>
        <p>
          The browser keeps one file for up to {n.stashHours} hours. If you sign
          in from the header or the time limit expires, drop the file again.
          Opening the home page while signed in clears the stored file.
        </p>
        <h2>Register slides hosted elsewhere by URL</h2>
        <ol>
          <li>Open the slides on the original site and copy the page URL.</li>
          <li>
            Paste it into “Document URL” on the home page or “Your slides” and
            choose “Register draft”. If signed out, choose “Sign in to continue”
            and sign in in the same tab.
          </li>
          <li>
            Open “Author preview” on the edit page. If the original site blocks
            embedding, readers will see a link to that site.
          </li>
        </ol>
        <h2>Publish after checking the preview</h2>
        <p>
          Choose “Publish” on the edit page to let readers open the share URL.
          For externally hosted slides, the original site controls who can open
          the source.
        </p>

        <p>
          To stop publishing, press “Stop publishing” on the same page. Readers
          can no longer open the slides; publish again and they open at the same
          URL. A new version received afterwards does not publish again by
          itself.
        </p>
        <p>
          For the first {n.newAuthorDays} days after you register, you can start
          up to {n.newAuthorPerDay} new slides in any {n.newAuthorWindowHours}{' '}
          hours. When you reach the limit, it says “You can't put up any more
          today” (
          <a href="/help/slides/daily-limit">
            When it says “You can't put up any more today”
          </a>
          ). Putting a new version on a slide you already have does not count (
          <a href="/help/slides/replace">Replace slides</a>).
        </p>
      </>
    ),
  },
})
