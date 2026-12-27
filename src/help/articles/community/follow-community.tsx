/** @jsxImportSource hono/jsx */
import { routeOf } from '@/zero/shared'
import { defineArticle } from '../../article'

export default defineArticle({
  order: 110,
  form: 'reference',
  related: ['community/create-community'],
  ja: {
    title: 'コミュニティをフォローする',
    lead: () => (
      <>
        コミュニティのページの「フォロー」を押すと、そのコミュニティに新しいスライドが入ったときに、ヘッダーのベルのお知らせに届きます(お知らせは、設定で受け取らないようにもできます)。
      </>
    ),
    body: () => (
      <p>
        ログインが必要です。
        <a href={routeOf('GET /communities')}>コミュニティの一覧</a>
        の「+」でもフォローできます。「フォロー中」をもう一度押すと外れます。コミュニティがフォローされても、管理者へのお知らせはありません。
      </p>
    ),
  },
  en: {
    title: 'Follow a community',
    lead: () => (
      <>
        Press “Follow” on a community’s page, and you are told in the bell’s
        notifications when a new slide comes into it (you can turn these off in
        the settings).
      </>
    ),
    body: () => (
      <p>
        You need to be signed in. You can also press “+” in the{' '}
        <a href={routeOf('GET /communities')}>list of communities</a>. Press
        “Following” again to stop. Nobody is told when a community is followed.
      </p>
    ),
  },
})
