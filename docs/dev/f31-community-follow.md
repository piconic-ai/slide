# コミュニティのフォローの実装設計

[コミュニティをフォローする](../features/f31-community-follow.md) を実装するための契約。ここでは、フォローの表、フォローと解除の経路、コミュニティのページの「フォロー」と「フォロワー」のタブ、削除と退会での扱いを扱う。

## 保存

表 `community_follows` に、「だれが、どのコミュニティを」を 1 行で持つ(migration `0058_community_follows.sql`)。

| 列 | 内容 |
| --- | --- |
| `user_id` | フォローした人。利用者の id |
| `community_id` | フォローされたコミュニティ。`communities.id` を参照する |
| `created_at` | フォローした日時(秒) |

主キーは 2 つの組である。同じコミュニティを 2 度フォローしても、行は 1 つで、最初の日時を保つ。フォロワーのタブを新しい順に引くために、`(community_id, created_at)` に索引を置く。人のフォローの一覧は、主キーの先頭の `user_id` で引く。

`followCommunity`(`src/communities/follow-store.ts`)は、1 つの文で、フォローした人にアカウントがあり、停止されておらず、コミュニティがあってハンドルを持つときだけ行を足す。ブロックは条件に入れない(F32-AC17、F31-AC12)。フォローと解除そのものでは、お知らせを足さない(F31-AC19)。新しいスライドが入ったときのお知らせは、[お知らせの実装設計](f20-notifications.md)にある。解除(`unfollowCommunity`)は行を消すだけである。

コミュニティを作ると、`createCommunity`(`src/communities/store.ts`)が、ハンドル、コミュニティの行、管理者の行と同じ D1 バッチ(`takeHandle` の `rest`)で、作った人のフォローの行を足す。日時は、作った日時と同じである。どの行も、ハンドルを取れたとき(`ownsHandle`)だけ書くので、ハンドルや紐づけ用リンクで断られたときは、フォローの行も残らない(F31-AC17)。運営や管理者が管理者を足す `addCommunityAdmin` は、フォローを足さない。

コミュニティを削除すると、`deleteCommunity`(`src/communities/admin-store.ts`)の同じ D1 バッチで、そのコミュニティの名前を持つお知らせ(`notifications.community_id`)と、フォローを、この順に消す(F31-AC13)。お知らせが `communities` を参照するため、お知らせを先に消す。退会すると、`markAccountDeleted`(`src/decks/deletion-store.ts`)の同じ D1 バッチで、その人のフォローを消す(F31-AC15)。

## フォローと解除の経路

ボタンは、人のフォローのボタンと同じ部品(`followButton`、`src/follows/pages.tsx`)で描く。人のフォローの `followForm` も、これを使う。人のフォローと同じく、「フォロー」は白のピル(`button-secondary`)、「フォロー中」も白のピル(`button-secondary following`)にする(F31-AC1。2026-11-25 の依頼者の回答で、墨のピルをやめた)。読み上げには、コミュニティの名前を入れる(「Kanagawa.pm をフォローする」「Kanagawa.pm のフォローを解除する」)。

| 経路 | 動作 |
| --- | --- |
| `POST /communities/follows` | `handle` のコミュニティを、ログインしている人がフォローする。303 で `back` に戻る |
| `POST /communities/follows/release` | `handle` のコミュニティのフォローを外す。303 で `back` に戻る |

`back` は、人のフォローの戻り先と同じく `returnToShare`(`src/share/path.ts`)で検査し、正規の形でないときは `/my/slides` に戻す。コミュニティのハンドルでない値(人のハンドル、だれも持たないハンドル、ハンドルの形でない値)は、何も変えずに戻す。`Accept: application/json` のときは、操作の後の状態を `{"following": true}` か `{"following": false}` で返す。

ログインしていない人には、ボタンの代わりに、ログインを促すモーダルを開くリンクを出す(F31-AC2)。モーダルは人のフォローと同じ部品(`loginPrompt`、`src/site/login-prompt.ts`)で、種類 `follow-community` の文言を持つ。「ログインして続ける」は `/login?to=<元のページ>` に進み、ログインの後は元のページに戻る。フォローの続きはしない(F21-AC61 と同じ)。スクリプトが無いときは、リンクがそのまま `/login?to=…` に進む。ログインが切れた後にフォームが届いたときは、何も保存せず、303 で同じ `/login?to=…` に送る(JSON なら 401)。

両方の経路は、フォームの `Content-Type` と CSRF を検査し、人のフォローと同じ頻度制限(`management`)に数える。

## コミュニティのページ

頭の「フォロー」は、作業 C の置き場所(`communityFollowFrame`、`src/communities/follow-frames.tsx`)に入れる。戻り先は、開いているタブのパスである。頭には数を出さない(D-51)。

「フォロワー」のタブ(`/@handle/followers`)は、人のフォロワーの一覧と同じ部品(`peopleListBody`、`src/follows/people-pages.tsx`)で、フォローの新しい順に、1 ページ 50 人で並べる(F31-AC10)。行のボタンは、その人をフォローするボタンで、同じタブに戻る。タブの横の数(`countCommunityFollowers`、`src/communities/followers-store.ts`)は、一覧と同じ条件で数える。退会した人と停止中の人は、だれにも出さない。見ている人がミュートした人は、その人に出さない。`?page=` が正規の値でないときは 404 にする。

## トップ

トップに、フォローしているコミュニティの新着は出ない(2026-12-26 にやめた。[トップを、集まりのポスターから始める](../features/f44-home-timeline.md) の F44-AC45)。新しいスライドが入ったことは、お知らせで届く。トップの「コミュニティ」は、まだフォローしていないコミュニティを、作った新しい順に、名前だけで並べ、その場でフォローできる(F44-AC18、F44-AC46。`components/HomeCommunities.tsx`)。

## プロフィールのコミュニティのタブ

`/@handle/communities`(`communitiesListFrame`、`src/profile/community-frames.ts`)は、その人がフォローしているか、管理しているコミュニティを、集まりと同じポスター(`components/Poster.tsx`)で、1 ページ 50 件で並べる(F31-AC20、F31-AC18)。両方に当たるコミュニティも 1 回だけ出す。並びは、フォローの `created_at` と管理者の `added_at` の、持っている方の新しい方(両方あれば大きい方)の新しい順で、同じ日時はコミュニティの番号の順にする。見出しは置かない。だれのプロフィールでも、ログインしていなくても見られる(F31-AC9、D-50)。

1 件ごとに、名前(コミュニティのページへのリンク)、その人が管理者なら鍵の印(`adminBadge`。読み上げは「管理者」。F30-AC34)、見ている人がフォローするための「+」(`components/FollowOffer.tsx`。トップと同じで、ページを移らない。ログインしていない人には、ログインを促すモーダルを開く)。その下に、そのコミュニティに入った一般公開中のスライドを、新しい順に 4 枚、1 列で出す。スライドが無いコミュニティは、名前だけを出す。フォロワー数とイベント数は出さない。

| 関数(`src/profile/communities-store.ts`) | 内容 |
| --- | --- |
| `countProfileFollows` | タブの横の「フォロー中」「フォロワー」「コミュニティ」の数。1 回の D1 の batch で読む。コミュニティは、一覧と同じ条件(フォローか管理者の行があり、ハンドルを持つもの)で数える |
| `listProfileCommunities` | 1 ページのコミュニティ。フォローの行と管理者の行の `community_id` の `UNION` で 1 回ずつに絞り、その人の両方の行を左結合して、管理者か、並びの日時を読む。見ている人もフォローしているかも、同じ問い合わせで読む |
| `listRecentCommunityTalks` | ページのコミュニティごとの新しいスライド 4 枚。トップの新着と同じく、一覧から開けるものだけで、見ている人がミュート・ブロックした作者を除く(F32-AC22)。1 回の問い合わせで、`ROW_NUMBER()` でコミュニティごとに数える |

コミュニティを削除すると、フォローの行が消えるので、タブと数からも消える(F31-AC13)。`?page=` が正規の値でないときは 404 にする。

プロフィールの頭には、4 つの数を出さない(D-51。第二スコープの F21-AC62 のとおり、数はタブの横だけにある)。
