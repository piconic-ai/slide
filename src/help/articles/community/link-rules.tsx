/** @jsxImportSource hono/jsx */
import { defineArticle } from '../../article'
import { SERVICE_NAME } from '../../../site/service'
import { LUMA_FEED_FORM } from '../../../communities/link-rules'
import { HELP_BOT_PATH } from '../../paths'

export default defineArticle({
  order: 90,
  form: 'reference',
  related: ['community/create-community', 'community/list-event-talks'],
  ja: {
    title: '紐づけ用リンクを決める',
    lead: () => (
      <>
        紐づけ用リンクは、イベントを募集しているグループのページか、GitHub
        のリポジトリの URL です。
      </>
    ),
    body: (n) => (
      <>
        <p>1 つ以上、{n.communityLinks} 個まで入れられます。</p>
        <ul>
          <li>
            connpass: <code>https://グループ名.connpass.com/</code>
          </li>
          <li>
            Doorkeeper: <code>https://グループ名.doorkeeper.jp/</code>
          </li>
          <li>
            Luma: カレンダーの「iCal で購読」の URL(
            <code>{LUMA_FEED_FORM}</code>)。カレンダーのページの URL
            ではありません。
          </li>
          <li>
            GitHub のリポジトリ:{' '}
            <code>https://github.com/オーナー名/リポジトリ名</code>
            (リポジトリのトップだけ)
          </li>
          <li>
            自前のサイト: <code>https://ホスト名/</code>(トップだけ)
          </li>
        </ul>
        <ul>
          <li>
            関連リンクの URL
            のホスト名が、紐づけ用リンクのホスト名と同じなら、種類を問わず、そのリンクとスライドがコミュニティに入ります。コミュニティを作る前からあるリンクも入ります。
            <code>www.</code> の有無は、別のホスト名です。
          </li>
          <li>
            GitHub のリポジトリは、ホスト名ではなく、リポジトリの URL
            で照らします。関連リンクがそのリポジトリのトップの URL
            なら、種類を問わず入ります(大文字と小文字、末尾の /、? の後ろ、www.
            の有無は問いません)。リポジトリの下のページ(issue、プルリクエスト、ファイルなど)や、同じ持ち主の別のリポジトリのリンクは入りません。
          </li>
          <li>
            Luma は、{SERVICE_NAME}{' '}
            がカレンダーの配信を読み、そこに並ぶイベントの発表を入れます(
            <a href={HELP_BOT_PATH}>配信を読むボット</a>)。
          </li>
          <li>
            connpass のイベントは、そのイベントのリンクがどれもグループ名の無い{' '}
            <code>https://connpass.com/event/番号/</code>{' '}
            のときは、どのコミュニティにも入りません。1
            本でもグループ名の付いたリンクがあれば、そのグループのコミュニティに入ります。
          </li>
          <li>
            <code>connpass.com</code>、<code>doorkeeper.jp</code>、
            <code>x.com</code>{' '}
            など、だれでも使うサイトのリンクは入れられません。グループのページ、GitHub
            のリポジトリ、自前のサイトのトップのどれかを入れます。
          </li>
          <li>
            1 つのリンクは、1
            つのコミュニティにだけ入れられます。ほかのコミュニティが使っているリンクは、入れられません。
          </li>
          <li>
            紐づけ用リンクを外すと、そのリンクで入っていたリンクが、コミュニティから外れます。スライドと関連リンクは残ります。
          </li>
          <li>グループの主催者かどうかは、{SERVICE_NAME} は確かめません。</li>
        </ul>
      </>
    ),
  },
  en: {
    title: 'Choose the links that gather talks',
    lead: () => (
      <>
        The links that gather talks are the URLs of the pages of the groups that
        hold your events, or the URLs of GitHub repositories.
      </>
    ),
    body: (n) => (
      <>
        <p>A community has at least one, up to {n.communityLinks}.</p>
        <ul>
          <li>
            connpass: <code>https://group-name.connpass.com/</code>
          </li>
          <li>
            Doorkeeper: <code>https://group-name.doorkeeper.jp/</code>
          </li>
          <li>
            Luma: the calendar’s “Subscribe with iCal” address (
            <code>{LUMA_FEED_FORM}</code>), not the calendar’s page.
          </li>
          <li>
            GitHub repository: <code>https://github.com/owner/repository</code>{' '}
            (the repository’s top page only)
          </li>
          <li>
            Your own site: <code>https://host-name/</code> (the top only)
          </li>
        </ul>
        <ul>
          <li>
            When the host name of a related link’s URL is the host name of a
            link, that related link and its slides join the community, whatever
            its kind, including links from before the community was made. With
            and without <code>www.</code> are different host names.
          </li>
          <li>
            A GitHub repository is matched by its address, not by the host. A
            related link at the repository’s top page joins, whatever its kind
            (upper or lower case, a final /, what follows ?, and www. do not
            matter). Pages under the repository (issues, pull requests, files)
            and other repositories of the same owner do not join.
          </li>
          <li>
            For Luma, {SERVICE_NAME} reads the calendar’s feed and adds the
            talks at the events in it (
            <a href={HELP_BOT_PATH}>the feed-reading bot</a>).
          </li>
          <li>
            A connpass event joins no community when every link to it is{' '}
            <code>https://connpass.com/event/number/</code>, with no group name.
            If even one link to it has a group name, it joins that group’s
            community.
          </li>
          <li>
            A site everyone uses, such as <code>connpass.com</code>,{' '}
            <code>doorkeeper.jp</code> or <code>x.com</code>, cannot be a link.
            Enter your group’s page, a GitHub repository, or the top of your own
            site.
          </li>
          <li>
            A link belongs to one community only. A link another community uses
            cannot be added.
          </li>
          <li>
            Removing a link takes out the related links it brought in. The
            slides and their related links stay.
          </li>
          <li>{SERVICE_NAME} does not check that you organize the group.</li>
        </ul>
      </>
    ),
  },
})
