/** @jsxImportSource hono/jsx */
import { defineArticle } from '../../article'

export default defineArticle({
  order: 100,
  form: 'reference',
  related: [
    'community/create-community',
    'community/delete-community',
    'community/add-external-slides',
  ],
  ja: {
    title: 'コミュニティを管理する',
    lead: () => (
      <>
        管理者は、「コミュニティを編集」から、名前、説明、画像、リンクを直せ、ほかの人を管理者に足せます。
      </>
    ),
    body: (n) => (
      <ul>
        <li>
          管理者は、コミュニティのページの「コミュニティを編集」から、名前、説明(
          {n.communityDescriptionChars} 文字まで)、ロゴ({n.logoMb} MB
          まで)、カバー画像({n.coverMb} MB まで)、ほかのリンク(
          {n.communitySites} つまで)、紐づけ用リンクを直せます。画像は
          PNG、JPEG、WebP です。
        </li>
        <li>
          管理者は、ハンドルで別の人を管理者に足せます。ほかの管理者を外すことも、自分が外れることもできます。最後の
          1 人は外れられません。
        </li>
        <li>
          外部スライドを整理する人を任命するには、「モデレーター」でハンドルを入力し、候補から相手を選びます。プロフィールを確認して「任命する」を押します。任命を解除しても、その人が掲載した資料は残ります。
        </li>
        <li>
          管理者は、コミュニティに入ったスライドやフォロワーを外せません。
        </li>
        <li>
          自分が管理しているコミュニティは、アカウントのメニューの
          <a href="/my/communities">コミュニティの管理</a>
          に並び、それぞれの「編集する」から編集のページへ進めます。
        </li>
      </ul>
    ),
  },
  en: {
    title: 'Manage a community',
    lead: () => (
      <>
        An admin can fix the name, the description, the images and the links in
        “Edit community”, and add other admins.
      </>
    ),
    body: (n) => (
      <ul>
        <li>
          From “Edit community” on the community’s page, admins can change its
          name, its description (up to {n.communityDescriptionChars}{' '}
          characters), its logo (up to {n.logoMb} MB), its cover image (up to{' '}
          {n.coverMb} MB), its other links (up to {n.communitySites}) and its
          links that gather slides. Images are PNG, JPEG or WebP.
        </li>
        <li>
          An admin can add another person as an admin by their handle, remove
          other admins, and stop being one. The last admin cannot leave.
        </li>
        <li>
          To appoint someone to maintain external slide listings, enter their
          handle under “Moderators” and select their account. You can open their
          profile before you appoint them. Removing a moderator keeps the slides
          they listed.
        </li>
        <li>Admins cannot remove slides or followers from the community.</li>
        <li>
          The communities you run are listed in{' '}
          <a href="/my/communities">Your communities</a> in the account menu,
          each with “Edit” to its editing page.
        </li>
      </ul>
    ),
  },
})
