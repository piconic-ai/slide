/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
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
          ヘッダーの「アップロード」を押して、
          <a href={routeOf('GET /upload')}>アップロードの画面</a>を開きます。
        </p>
        <img
          class="help-registration-image"
          src="/help-images/register-slides-ja.png"
          alt="アップロードの画面。点線の枠の中に「ファイルを選ぶ」のボタン、その下に URL の欄があります。"
        />
        {n.invitationOnly && (
          <p>
            招待されたメールアドレスで<a href="/help/start/sign-in">ログイン</a>
            してください。
          </p>
        )}
        <h2>手元のファイルを使う</h2>
        <ol>
          <li>
            枠の中の「ファイルを選ぶ」を押します。パソコンでは、枠かトップの画面に、ファイルをドラッグ&amp;ドロップしても置けます。
          </li>
          <li>
            パソコンやスマートフォンに保存した HTML ファイルか ZIP
            ファイルを選びます。
          </li>
        </ol>
        <p>パソコンでは、ファイルをこの枠にドラッグしても登録できます。</p>
        <h2>別のサイトで公開したスライドを使う</h2>
        <ol>
          <li>スライドが載っているページを開き、その URL をコピーします。</li>
          <li>
            アップロードの画面の「ほかのサイトのスライドは URL
            で」の欄に貼り付けます。
          </li>
          <li>
            「登録」を押します。ログイン前なら、ログインの画面が開き、ログインを終えると登録されます。
          </li>
        </ol>
        <p>
          題名と説明は、資料のページから取ります。取れないときは URL
          が題名になるので、編集画面で付けてください。編集画面で保存した題名と説明は、資料のページが変わっても残ります。「資料の値に戻す」を押すと、資料のページに従います。
        </p>
        <p>
          ログインしていないときは、このタブで「ログインして続ける」を押し、メールのコードでログインして、
          {n.continueMinutes}{' '}
          分以内に戻ると、自動で受け取ります。選んだファイルや URL
          を選び直す必要はありません。ヘッダーの「ログイン」からログインしたときや、
          {n.continueMinutes}{' '}
          分を過ぎたときは自動では受け取らないので、もう一度ドロップするか、URL
          を貼り付けてください。ファイルを預かるのは 1 件だけで、{n.stashHours}{' '}
          時間たつと捨てます。
        </p>
        <h2>公開する</h2>
        <p>
          編集画面の「読む人に見えるところ」の「見る」を押すと、共有 URL
          でスライドが開きます。公開するまでは、あなただけに見えます。上の帯の「公開する」で公開し、あなたの名前のそばの「編集する」で編集画面に進めます。公開したあとの「編集する」は、「⋯」の中にあります。編集画面の「公開する」でも公開できます。共有
          URL を読者に渡せます。
        </p>
        <p>
          登録から {n.newAuthorDays}{' '}
          日のあいだは、新しく置き始められるスライドは、直近{' '}
          {n.newAuthorWindowHours} 時間に {n.newAuthorPerDay}{' '}
          本までです。上限に達すると「今日はこれ以上置けません」と出ます(
          <a href="/help/slides/daily-limit">
            「今日はこれ以上置けません」と出たとき
          </a>
          )。新しい版への差し替えは、数えません(
          <a href="/help/slides/replace">スライドを差し替える</a>)。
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
          alt="The page to upload: a button to choose a file inside a dashed frame, and a field for a URL under it."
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
            On the <a href={routeOf('GET /upload')}>upload page</a> (“Upload” in
            the header) or “Your slides”, drop your file into the frame or click
            “Choose a file”. You can also drop it anywhere on the home page.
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
          The browser keeps only one file, and it is discarded after{' '}
          {n.stashHours} hours. If you sign in from the header or take longer,
          drop the file again. Opening the upload page while signed in clears
          the stored file.
        </p>
        <h2>Register slides hosted elsewhere by URL</h2>
        <ol>
          <li>Open the slides on the original site and copy the page URL.</li>
          <li>
            Paste it into “Slides on another site, by URL” on the upload page or
            “Your slides” and choose “Add”. If you are signed out, sign in in
            the same tab, and the slides are registered when you come back.
          </li>
          <li>
            Choose “View” beside “What readers see” on the edit page. The slides
            open at their share URL, which only you can open until you publish.
            If the original site blocks embedding, readers will see a link to
            that site.
          </li>
        </ol>
        <p>
          The title and description come from the original page. When it gives
          no title, the URL becomes the title, so give one on the edit page. A
          title or description you save there stays when the page changes;
          choose “Use the document’s value” to follow the page again.
        </p>
        <h2>Publish after checking the preview</h2>
        <p>
          Choose “Publish” on the edit page, or on the band at the top of the
          share URL, to let readers open it. “Edit” by your name there leads to
          the edit page; once the slides are public, it is under “⋯”. For
          externally hosted slides, the original site controls who can open the
          source.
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
