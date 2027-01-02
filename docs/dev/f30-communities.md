# コミュニティの実装設計

[コミュニティをつくる](../features/f30-communities.md) の設計。ハンドルの表と取り方は [人とコミュニティが分け合うハンドルの実装設計](f30-handles.md)、イベントの表と URL の鍵は [イベントの発表の実装設計](f29-event-talks.md)、コミュニティに入るリンクの条件、「リンク」のタブ、リンクのページは [リンクによる集約の実装設計](f45-link-gathering.md) にある。

## 表

migration は 0056(`migrations/0056_communities.sql`)。足すだけで、既存の表と列は変えない(D-04)。GitHub のリポジトリのために、0089(`migrations/0089_github_repo_links.sql`)が `community_repo_links` と `related_links.repo_url` を足す(下の「GitHub のリポジトリ」)。

| 表 | 列 | 役割 |
| --- | --- | --- |
| `communities` | `id`(主キー、正の整数)、`name`、`description`、`color`、`sites`、`logo_at`、`cover_at`、`created_at` | コミュニティ。ハンドルは持たず、`handles`(`owner_kind = 'community'`、`owner_id` は `id` の文字列)から引く |
| `community_admins` | `community_id`、`user_id`、`added_at`(主キーは前の 2 つ) | 管理者。`user_id` の索引で、人の管理しているコミュニティを引く |
| `community_links` | `id`、`community_id`、`url`(一意)、`kind`、`host`、`created_at` | 紐づけ用リンク。`url` はそろえた綴りで、一意の索引が 1 つのリンクを 1 つのコミュニティに限る(D-34)。`host` は照らし合わせに使うホスト名で、Luma のカレンダーだけが NULL(CHECK) |
| `community_repo_links` | `id`、`community_id`、`url`(一意)、`created_at` | 紐づけ用リンクのうち GitHub のリポジトリ。`url` は `https://github.com/<owner>/<repo>` の小文字で、1 つのリポジトリを 1 つのコミュニティに限る(F30-AC91)。`community_links` には入れない |
| `community_feed_events` | `link_id`、`event_key`、`added_at` | Luma のカレンダーの配信に並ぶイベントの鍵。作業 L が書く |

- `id` は、作る経路が乱数で選ぶ(`crypto.getRandomValues` で 1〜2^53-1)。ハンドルを取る batch で、コミュニティの行より先に `handles` の行を書くため、自動の番号は使えない。
- `color` は、使っていない。2026-12-27 に、コミュニティの色をなくした(F30-AC22)。1 つ前の版の Worker が読むので、列は残し、新しい行には決まった値(`navy`)を書く。`INSERT` が `color` を名指しするので、列を消すのは、列があってもなくても作れる版を本番に出したあとである([#1656](https://github.com/piconic-ai/slide/issues/1656))。
- `sites` は「ほかのリンク」(D-37)の JSON の配列で、3 つまで(CHECK)。読むときに zod で解析する。
- `logo_at`、`cover_at` は、アップロードした画像を置いた時刻(ミリ秒)。画像の URL の版にする。NULL なら、ロゴは頭文字になり、カバー画像は出ない。
- リンクとコミュニティの対応は、表に書き写さない。読むときに、紐づけ用リンクのホスト名と、関連リンクに書かれたホスト名(イベントのリンクは `related_link_events.host`、ほかのリンクは `related_links.link_host`)を突き合わせる(下の「照らし合わせ」)。紐づけ用リンクを足しても外しても、イベントが後から作られても、対応を作り直す処理が要らない(D-35)。照らし合わせのために、`related_link_events.host` に索引を足す。

## 紐づけ用リンクの判定

`src/communities/link-rules.ts` の `checkCommunityLink` が、入力された 1 本を読む(D-32、F30-AC82、F30-AC83)。リンク先には取りに行かない(D-02)。

| 種類 | 形 | そろえた綴り | `host` |
| --- | --- | --- | --- |
| connpass | `https://<グループ>.connpass.com/` | 同じ | `<グループ>.connpass.com` |
| Doorkeeper | `https://<グループ>.doorkeeper.jp/` | 同じ | `<グループ>.doorkeeper.jp` |
| Luma | `https://api.luma.com/ics/get?entity=calendar&id=cal-…`(D-05) | `entity` と `id` だけを残す | なし |
| GitHub のリポジトリ | `https://github.com/<owner>/<repo>` | 小文字にそろえる(F30-AC85) | なし(`community_repo_links` に入る。下の「GitHub のリポジトリ」) |
| 自前のサイト | `https://<ホスト名>/` | 同じ | `<ホスト名>` |

- `http` も受け取り、`https` にそろえる。ホスト名は小文字にし、末尾の `.` を外す。クエリとフラグメントは捨てる。
- パスはトップ(`/`)だけ(GitHub のリポジトリは `/<owner>/<repo>` だけ)。イベントの URL やグループの下のページは `not_top` で断る。
- ユーザー名、パスワード、ポートのある URL、ホスト名の形でないもの(`localhost` など、`.` のないもの)は `invalid` で断る。
- `luma.com`、`www.luma.com`、`lu.ma` のページと、形の違う `api.luma.com` の URL は `luma_calendar` で断る(カレンダーの iCal の URL を入れてもらう)。カレンダーの番号の形(`LUMA_CALENDAR_ID`)、パス(`LUMA_FEED_PATH`)、そろえた綴りの組み立て(`lumaFeedUrl`)は、配信の取得の側(`src/feeds/luma-url.ts`)と同じものを使う。
- connpass と Doorkeeper のグループは、イベントの URL の判定と同じ `groupOf`(`src/events/event-url.ts`)で読む。
- 同じリンクを 2 回入れたときは、1 つにまとめる。1 つ以上、10 個まで(F30-AC17)。

### だれでも使うサイトのホスト名

次のホスト名と、その下のすべてのサブドメイン(`sites.google.com`、`gist.github.com`(`github.com` と `www.github.com` はここに入れず、リポジトリとして読む。ほかの `*.github.com` は断る)、`ja.wikipedia.org`、`us02web.zoom.us`、`<グループ>.peatix.com` など)は、自前のサイトとして断る(`public_host`)。一覧は `PUBLIC_HOSTS`、判定は `isPublicHost`(`endsWith` で見る)にある。

`connpass.com`、`doorkeeper.jp`、`luma.com`、`lu.ma`、`api.luma.com`、`peatix.com`、`techplay.jp`、`gitlab.com`、`x.com`、`twitter.com`、`facebook.com`、`instagram.com`、`threads.net`、`bsky.app`、`linkedin.com`、`youtube.com`、`youtu.be`、`tiktok.com`、`discord.com`、`discord.gg`、`slack.com`、`meetup.com`、`eventbrite.com`、`eventbrite.co.jp`、`zoom.us`、`speakerdeck.com`、`slideshare.net`、`docs.google.com`、`google.com`、`forms.gle`、`notion.so`、`notion.site`、`note.com`、`qiita.com`、`zenn.dev`、`medium.com`、`hatenablog.com`、`wikipedia.org`、`slide.community`、`microsoft.com`、`live.com`、`office.com`、`sharepoint.com`、`apple.com`、`icloud.com`、`amazon.com`、`amazon.co.jp`、`yahoo.co.jp`、`line.me`、`mixi.jp`、`hatena.ne.jp`、`scrapbox.io`、`cosense.io`、`canva.com`、`figma.com`、`miro.com`、`reddit.com`、`pixiv.net`、`nicovideo.jp`、`twitch.tv`、`vimeo.com`、`wordpress.com`、`blogspot.com`、`tumblr.com`、`substack.com`、`dev.to`、`stackoverflow.com`

短縮 URL のホスト名も断る: `t.co`、`bit.ly`、`goo.gl`、`tinyurl.com`、`ow.ly`、`buff.ly`、`is.gd`、`amzn.to`、`lnkd.in`、`x.gd`

connpass と Doorkeeper のサブドメインのうち、サービスが自分で使う語(`www`、`api`、`m`、`help`、`blog`、`support`、`docs`、`status`、`static`、`media`、`img`、`images`、`cdn`、`assets`、`app`、`admin`、`mail`、`manage`、`dev`、`test`、`staging`。一覧は `SERVICE_SUBDOMAINS`)は、グループではない。`https://www.connpass.com/event/<番号>/` はグループ名の無いイベントなので、`www.connpass.com` を紐づけ用リンクにすると、グループ名の無いイベントが集まってしまう(D-33、F30-AC16)。だれでも使うサイトとして断る。

`<名前>.github.io` のような、人ごとのホスト名(一覧のホストの下ではないもの)は、自前のサイトとして受け取る。

### 重複

1 つのリンクは 1 つのコミュニティにだけ属する(D-34、F30-AC13)。保存の前に `findLinkOwners` で、ほかのコミュニティが持つリンク(リポジトリも含む。書き方が違っても同じ)とそのハンドルを引き、欄の下に「このリンクは slide.community/@(ハンドル) がすでに使っています。」を出す。確かめてから書くまでの間にほかのコミュニティが取ったときは、`community_links.url` の一意の索引で書き込みが止まり、batch 全体(外すリンクの削除を含む)が巻き戻る。作るときは `takeHandle` の `precondition` で、ハンドルも含めて何も書かない。

## GitHub のリポジトリ

GitHub のリポジトリを、紐づけ用リンクにできる(F30-AC82〜F30-AC96、[#1232](https://github.com/piconic-ai/slide/issues/1232))。ホスト名で照らす 4 種類とは、保存と照らし方が違う。

### 形と断る理由

`checkCommunityLink` は、ホスト名が `github.com` か `www.github.com` の URL を `checkGithubRepo`(`src/communities/github-repo-rules.ts`、純粋)に回す。ほかの `*.github.com`(`gist.github.com`、`api.github.com`)は、これまでどおり `public_host` で断る(F30-AC84)。

- 通る形は `/<owner>/<repo>` だけ。末尾の `/` は可。owner は英数字と `-` の 1〜39 文字で、先頭と末尾が `-` でない。repo は英数字と `.`、`_`、`-` の 1〜100 文字で、`.` と `..` でなく、末尾が `.git` でない(F30-AC84、F30-AC88)。
- 断る理由は 3 つで、見る順は予約語、区間の数、名前の順である。
  - `github_reserved`: 1 つ目の区間を小文字にしたものが予約語(`/orgs/<名前>`、`/features/<名前>` など。F30-AC87)。
  - `github_not_repo`: 区間が 2 つでない(オーナーだけ、リポジトリの下のページ、空の区間。F30-AC86)。`URL` が `.` と `..` の区間(`%2e` も)を先に畳むので、`/o/..` もここで断る。
  - `github_name`: owner か repo が名前の決まりに合わない(F30-AC88)。
- 断る文は `src/communities/link-fields.tsx` にある(日本語と英語。文面は作った人が決めた案で、依頼者が PR で読む)。

### そろえ方

`githubRepoUrlOf(href)`(`src/links/github-repo.ts`、純粋)が、`http`、`www.`、末尾の `/`、クエリ、フラグメント、大文字と小文字を畳み、`https://github.com/<owner>/<repo>`(小文字)にする(F30-AC85)。紐づけ用リンクの保存と、関連リンクの `repo_url` が、同じ関数を使う。`githubRepoUrlOf` は形だけを見て、名前の決まりと予約語は見ない。決まりに合わない関連リンクの `repo_url` は、どのコミュニティの `url` とも等しくならないので、照らし合わせの結果は同じである。決まりを関連リンクの側に入れないので、migration の SQL が単純になり、予約語の一覧を後で変えても、保存済みの `repo_url` を作り直さなくてよい。

### 保存

migration 0089(`migrations/0089_github_repo_links.sql`)は、足すだけである(D-04。`DROP`、`DELETE`、表の作り直しを含まない)。

| 場所 | 内容 |
| --- | --- |
| `community_repo_links`(新しい表) | `id`、`community_id`、`url`(一意、`https://github.com/<owner>/<repo>` の小文字。CHECK で長さ 1〜300、小文字、形)、`created_at`。コミュニティの索引つき。1 つのリポジトリは 1 つのコミュニティにだけ属する(F30-AC91)。`url` の一意の索引が、確かめてから書くまでの競合を止める(`community_links.url` と同じ守り) |
| `related_links.repo_url`(新しい列) | 関連リンクの URL がちょうどリポジトリのページなら、そろえた綴り。ほかは NULL。索引 `related_links_repo_url` つき。新しい行は `addLinkStatements` が `githubRepoUrlOf` で書き、保存済みの行は migration の SQL が同じ規則で埋める(`src/db/repo-url-migration.test.ts` が、2 つの結果が同じことを確かめる) |

- `community_links` は変えない。CHECK(4 種類と、Luma 以外は `host` あり)を変えるには表を作り直す必要があり、migration は足すだけにする決まり([デプロイ](deploy.md))に反するからである。このため `COMMUNITY_LINK_KINDS` は「`community_links` に入る種類」の 4 つのままで、`CommunityLink` の union に `kind: 'github'`(`host: null`)を足し、リポジトリは `community_repo_links` に入る。
- 紐づけ用リンクの読み出し(`listCommunityLinks`)と、重複の確かめ(`findLinkOwners`)は、2 つの表を **1 つの SQL**(UNION ALL)で読む。D1 の問い合わせの数は変わらない(`src/cost/per-use.test.ts`)。並びは、`community_links` の行、次に `community_repo_links` の行(どちらも `id` の順)。
- 0089 を当ててから新しい Worker が動くまでの間(と、Worker を 1 つ前の版に戻している間)に足された関連リンクの `repo_url` は NULL のままで、集まらない([f45 の「NULL の行」](f45-link-gathering.md#null-の行)と同じ扱い)。
- 1 つ前の版の Worker は、新しい表を読まず、新しい列を書かないので、新しいスキーマでも動く。ただし、リポジトリを持つコミュニティを、1 つ前の版の Worker が削除すると、`community_repo_links` の外部キーで失敗する(1 つ前の版の `deleteCommunity` はこの表を消さない)。Worker を戻している間は、リポジトリを持つコミュニティを削除しない。

### 照らし合わせ

ホスト名で照らしている場所すべてに、「`related_links.repo_url` が `community_repo_links.url` と等しい」枝を足した。ホスト名の枝は変えていない。`community_repo_links` が空なら、どの結果も以前と同じである。リポジトリは、ホスト名ではなく、リポジトリの URL で照らし、イベントの形のリンクも含む(F30-AC89)。リポジトリの下のページ、同じ owner の別のリポジトリ、`<repo>-other` は入らない(F30-AC90)。

| 場所 | 足したもの |
| --- | --- |
| `linksIn`、`linkInCommunity`(`src/communities/store.ts`) | イベントでないリンクの枝(`community_repo_links` と `related_links.repo_url`) |
| `inCommunity`(同) | イベントの枝(`related_link_events` から `related_links` を経て `repo_url`)。一般公開中のスライドのリンクだけ |
| `listMatches`(`src/communities/event-communities-store.ts`) | 同じイベントの枝。ホストと配信の枝を先、リポジトリの枝を後にして、既存の結果の並びを変えない。D1 は 1 文に束縛できる値が 100 個までなので、イベントの番号は JSON の 1 つの値として渡す |
| `findLinkCommunity`、`listLinkCommunities`(同) | ホストの集合とリポジトリの URL の集合を、1 回の問い合わせ(UNION ALL)で引く。ホスト名で当たるものを先にする。ホストだけを引いていた以前の関数を、この名前に替えた |
| `communityOfLink`(`src/links/link-community.ts`) | イベントでないリンクは、ホストのコミュニティ、なければ `githubRepoUrlOf(href)` のコミュニティ |
| `readGatheredPage`、`linkCommunityName`、`held`(`src/links/link-page-store.ts`) | `repo_url` でも当たる(1 人のスライドだけでもページが出る。F45-AC4) |
| `home-gatherings-store.ts`、`home-gathering-slides-store.ts`(`src/site/`) | トップの「最近の集まり」も、リポジトリで入ったリンクをコミュニティに入ったものとして数える(F45-AC4 と食い違わないため) |
| `meetingInCommunity`(`src/communities/external-membership-store.ts`) | F46 の外部のスライドの回。回の URL がコミュニティのリポジトリである場合と、その回に集まる公開スライドの関連リンクがリポジトリを指す場合(F46-AC3、F46-AC4)。保存済みの行は、`meeting_url` から SQL でリポジトリの URL を作る(`meetingRepoUrl`。`githubRepoUrlOf` と同じ結果であることをテストで確かめる)。関連リンクの 2 つの枝(ホストとリポジトリ)は 1 つの EXISTS にまとめ、回の鍵が追加の文に束縛される数を増やさない |

- 書き方違いの 1 つのリポジトリの関連リンクは、リンクのページと「リンク」のタブでは別の項目になる。集める鍵(F45-AC23)と、リポジトリで入る規則は別だからである。
- `.git`、`/tree`、`/issues`、ポート付きの形の関連リンクは入らない。

### 予約語の一覧と出典

F30-AC87 の予約語は、`GITHUB_RESERVED_OWNERS`(`src/communities/github-reserved-owners.ts`)に、空白で区切った 1 つの文字列を `split` した `Set` として置く。アプリは通信しない(定数。`scripts/outbound.test.mjs` に触れない)。

- 出典: `https://github.com/Mottie/github-reserved-names` の `reserved-names.json`。GitHub は予約語の公式の一覧を出していないので、この一覧を使う。
- 版: commit `1a017f43777cc5c2ed2992a3d81862fbe325c21b`。2026-12-12 に取り出した。302 語。ライセンスは MIT。
- 取り直す手順: `gh api "repos/Mottie/github-reserved-names/contents/reserved-names.json?ref=<commit>" --jq .content | base64 -d`。取り直したら、定数と、`src/communities/github-repo-rules.pure.test.ts` の語の数を直す。
- 一覧は小文字で、owner の形に合い、重複がなく、仕様の例(`orgs`、`topics`、`sponsors`、`features`、`marketplace`、`settings`)を含むことを、純粋なテストが確かめる。一覧は取り出したままにしてあり、手で足したり減らしたりしていない。
- 2026-12-12 に `gh api users/<語>` で、例の 6 語を引いた。`ghost` を除いて利用者はいなかった(`ghost` は公開リポジトリ 0 の GitHub の特別な利用者で、一覧にあるのが正しい)。

## 照らし合わせ

コミュニティに入るのは、紐づけ用リンクに合う関連リンクで、種類を問わない(D-33、F30-AC65、F30-AC16)。条件は `src/communities/store.ts` にあり、リンクの id の条件 `linkInCommunity(communityId, linkId)` と、スライドの id の条件 `deckInCommunity(communityId, deckId)` で使う。イベントだけの条件 `inCommunity(communityId)`(`events.id` の条件)も残り、イベントのリンクの判定と、viewer の「(コミュニティ名) のほかのイベントの発表」が使う。イベントでないリンクは、`related_links.link_host` が紐づけ用リンクの `host` と同じなら入る(`www.` の有無は別のホスト名)。細部は [リンクによる集約の実装設計](f45-link-gathering.md)の「コミュニティへの所属」に書いた。イベントのリンクは、次のとおりである。

- connpass、Doorkeeper、自前のサイト: イベントのリンクのうち 1 本でも、書かれたホスト名(`related_link_events.host`)が紐づけ用リンクの `host` と一致すれば入る。connpass のイベントは、グループの違うリンクが混ざることがある(B の設計)。それぞれのグループのコミュニティに入る。
- グループ名の無い `https://connpass.com/event/<番号>/` のリンクは、ホスト名が `connpass.com` で、これを持つコミュニティは無い(だれでも使うサイトとして断る)。どのコミュニティにも入らない。
- Luma: 配信に並ぶイベントの鍵(`community_feed_events.event_key`)が `events.key` と一致すれば入る。作業 L は、`listFeedLinks` でカレンダーの一覧を読み、`addFeedEvents(db, { linkId, keys, now })` で鍵を入れる。鍵は `eventRefOf(url).key`。スライドがまだ無いイベントの鍵も入れてよい(後から関連リンクが保存されたときに入る)。配信から消えた鍵は外さない(D-68)。
- 紐づけ用リンクを外すと(`replaceCommunityLinks`)、そのリンクの行と、Luma ならその配信の鍵が消え、そのリンクで入っていたリンクが外れる(F30-AC66)。

1 つのイベントが 2 つ以上のコミュニティに入ることがある(グループの違うリンクが混ざった connpass のイベント)。リンクのページの頭と、viewer の関連リンクの行のコミュニティには、紐づけ用リンクがいちばん先に足されたコミュニティを出す(`listEventCommunities`、`findLinkCommunity`。`src/communities/event-communities-store.ts`)。

## 管理者の判定

- 変更の経路(編集、画像、管理者、削除)は、どれも最初に `community_admins` で、ログイン中の人が管理者かを確かめる。ログインしていない人と、管理者でない人は、同じく 404 にする(コミュニティの有無と、管理者かどうかを外から区別させない)。`/@ハンドル/edit` も同じ。
- 管理者を外す処理は、1 つの文で「外したあとに 1 人以上残る」ことを条件にする。2 人が同時に互いを外しても、最後の 1 人は残る(F30-AC28)。
- 編集のページ(`src/communities/edit-page.tsx`)は、変えられるものを 1 行ずつ並べ、その場で開く(F30-AC105)。行は、スライドの編集と同じ `editItem`(`src/decks/edit-item.tsx`)で、保存していないものを守るのも、同じ `bindTextItem`(`src/decks/text-item-client.ts`)である。名前、説明、リンク、自動紐づけは 1 つのフォームで、行の終わりは、プロフィールの設定と同じ `textItem`(`src/decks/text-item.tsx`)が書く。画像、管理者、モデレーター、削除は、それぞれのフォームを持ち、結果は `?notice=` と行の id で、その行に戻って出す(`src/communities/edit-notice.ts`)。モデレーターの行だけは、読み込み直さずに変わるので、行ごと `ModeratorPanel`(`components/`)が描く。
- 編集のページの管理者の一覧(`adminsItem`、`src/communities/admin-page.tsx`)は、一覧に 1 人しかいないとき、その人の「管理者から外れる」を `disabled` で描き、理由の行を `aria-describedby` でつなぐ(F30-AC52)。一覧は、ハンドルのある管理者だけを数えるので、外す処理の数え方と合う。押せない状態は案内で、拒否はサーバーの条件が受け持つ。
- 管理者が直せるのは、名前、説明、ロゴ、カバー画像、ほかのリンク、紐づけ用リンクである(F30-AC102、F30-AC70)。イベント名(リンクのページの見出し)を直す経路は、2026-11-27 に消した(F45-AC20)。

## コミュニティの管理

`GET /my/communities`(`src/routes/my/communities.get.ts`)が、ログイン中の人の管理しているコミュニティを出す(F30-AC60、F30-AC61)。行は `listManagedCommunities`(`src/communities/admin-store.ts`)が `community_admins` から名前の順に引き、画面は `src/communities/manage-page.ts` が組む。スライドの管理(`src/decks/deck-list-page.ts`)と対にするため、一覧の行は同じ `.deck-rows` と `.deck-row` を使い、ロゴの列とタグの無い 3 列に置き換える。作る枠は、ドロップ枠と同じ大きさの実線の枠で、`/communities/new` へのリンクを持つ。

ログインしていない人には、スライドの管理と同じ `signInPrompt` を 401 で返し、ボタンに `?to=%2Fmy%2Fcommunities` を付ける(F30-AC62)。`landingOf`(`src/auth/landing.ts`)は、`to` がちょうど `/my/communities` のときだけそこへ戻し、ほかの形はスライドの管理へ送る。ヘッダーの「ログイン」も、`/share.js` がこのページでは同じ `to` を付ける。停止中の人は、`currentOwner` が投げる停止のエラーで、スライドの管理と同じ 403 の画面になる。`/my` は人とコミュニティのハンドルの予約語なので、この経路がハンドルとぶつかることは無い。このページは、はじめ `/communities/manage` にあった。2026-11-26 に `/my/communities` へ移し、古い URL は 404 にした(F30-AC64。転送は置かない)。

## 画像

第二スコープの顔写真と同じ形にする([設定のページの顔写真](f28-email-login.md))。サービスでは画像を縮めない(Workers に画像の処理系が無い)。

`CommunityPictureField` は選択が変わるか画面を離れると、前に選んだファイルの変換結果を破棄する。設定の顔写真と同じ `src/profile/picture-client.ts` が PNG を生成する。

1. ブラウザが、選んだファイルの先頭のバイトで PNG、JPEG、WebP かを確かめ(拡張子や `type` を信じない)、大きさ(カバー 2 MB、ロゴ 1 MB)を確かめる(F30-AC29)。
2. ブラウザが、カバーは中央を 4:1 に切り抜いて横 1600px(元が狭ければその幅)に、ロゴは中央の正方形を 256px に描き直し、PNG にして送る(F30-AC30)。描き直すので、元の画像のメタデータは残らない。元の画像は送らない。
3. サービスは、送られたものが決まった大きさの PNG であることを、`src/profile/picture-png.ts` と同じ読み方で確かめる(先頭のバイト、チャンクごとの長さと CRC、IHDR の幅と高さ)。カバーは幅 1〜1600、高さが幅の 1/4(四捨五入)。ロゴは 256 × 256。ほかは断る。表示に要るチャンクだけを残して、R2 に置く。
4. R2 の鍵は `communities/<id>/logo` と `communities/<id>/cover`。配る経路は `/communities/<id>/logo?v=<時刻>`、`/communities/<id>/cover?v=<時刻>` で、顔写真と同じヘッダー(`nosniff`、`sandbox` の CSP)を付ける。
5. 「頭文字に戻す」「カバー画像を削除する」は、行の時刻を NULL にしてから、R2 の物を消す(F30-AC101)。

送るときに縮めるので、2 MB を超える元のファイルを断るのはブラウザである。サービスは、縮めた後の PNG が大きさの上限(カバー 4 MB、ロゴ 512 KB)を超えるものを断る。どちらも、PNG でないものは断る。

## ロゴとカバー画像の見た目

- カバー画像は、アップロードした画像があるときだけ、コミュニティのページの名前の上に出す(`communityCover`、`src/communities/community-page.tsx`)。編集のページにも、いまの画像が出る。どちらの画像にも `referrerpolicy="no-referrer"` が付く。
- ロゴは、`logoInput`(`src/communities/logo.tsx`)が、アップロードしたロゴの URL か頭文字かを選んで props にし、`CommunityLogo`(`components/CommunityLogo.tsx`)が描く。コミュニティのページ、`/communities` の一覧、集まりのページ、お知らせは、どれも `logoInput` を使う。プロフィールのコミュニティのタブは、名前のポスターなので、ロゴを出さない。
- ロゴの頭文字は、名前の最初の 1 文字(書記素)を大文字にして、灰色の地に黒で出す(F30-AC100)。

## 削除

管理者が、ハンドルを入れて削除する(D-39、F30-AC32、F30-AC71)。入力がハンドルと一致しないときは、サービスが断る。

1 つの batch で、`releaseHandleSteps`(ハンドルを 90 日の保留へ、F30-AC8)、配信の鍵、紐づけ用リンク(リポジトリの `community_repo_links` の行も)、管理者、コミュニティの行を消す。R2 のロゴとカバー画像は、batch の後に消す。スライド、関連リンク、イベントは触らない。紐づけ用リンクが無くなるので、コミュニティに入ったことだけで出ていたリンクのページは、「まだありません」のページになる(F30-AC71)。コミュニティのフォローの行も、同じ batch で消す([コミュニティのフォローの実装設計](f31-community-follow.md))。

## 運営の画面

運営の画面(`src/operator/`)に、コミュニティの一覧と、次の操作を足す(F30-AC36)。どれも運営のホストだけが通る。

- 管理者を足す・外す(D-40)。ハンドルで人を指す。運営も、最後の 1 人は外せない(D-38)。管理者を移すときは、先に新しい人を足してから、前の人を外す。
- ハンドルを変える(D-36)。作業 A の `renameHandle` を呼ぶ。前の URL は新しい URL へ 301 で移る。
- 削除する。管理者の削除と同じ処理。

## 確かめ方

- 紐づけ用リンクの判定: `src/communities/link-rules.pure.test.ts`。
- 作る、照らし合わせ、配信の鍵: `src/communities/store.test.ts`(ローカルの D1)。
- GitHub のリポジトリ: 形と名前の決まりは `src/links/github-repo.pure.test.ts`、`src/communities/github-repo-rules.pure.test.ts`、`src/communities/github-repo-links.pure.test.ts`。migration は `src/db/repo-url-migration.test.ts`、`src/links/repo-url-store.test.ts`。保存と重複は `src/communities/github-repo-links.test.ts`、照らし合わせは `src/communities/github-repo-membership.test.ts`、リンクのページと viewer とトップは `src/links/github-repo-pages.test.ts`、`src/links/link-community-repo.pure.test.ts`、外部のスライドの回は `src/communities/github-repo-external.test.ts`、欄の説明とヘルプは `src/communities/github-repo-form-text.test.ts`、`src/help/github-repo-help.pure.test.ts`。

コミュニティの「リンク」タブでは、管理者が掲載した外部資料を作者が公開すると、同じ資料を作者のカードとして各回に表示する。先頭の6件と残り件数は、この置き換えと重複の除外を済ませた後に計算する。[外部資料の照合](f47-author-external-slides.md#コミュニティに掲載された資料)
