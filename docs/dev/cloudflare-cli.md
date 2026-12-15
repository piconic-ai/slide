# Cloudflare の道具を `cf` に揃える設計

開発、テスト、本番の反映、手順書で使う Cloudflare の道具を、`cf` と Vite と Miniflare だけにする。`wrangler` のパッケージと、サービスの Worker の設定ファイル(`wrangler.jsonc`、`wrangler.assets.jsonc`)は、段階 10a で外した。監視の Worker の設定も、`watcher/cloudflare.config.ts` に移した(段階 10b)。`AGENTS.md` の表と `dev-loop` skill の 1 行は、段階 10c で直した。`wrangler` の語が残るのは、この文書の「語を数える検査」にある場所だけである。進み具合は [#1294](https://github.com/piconic-ai/slide/issues/1294) にある。

この作業は、利用者から見える結果を持たない。そのため、機能の仕様(`docs/features/`)は作らず、確かめる条件をこの文書の [受け入れ条件](#受け入れ条件) に書く([リリースの流れの設計](release-flow.md)と同じ扱い)。

## 前提

- 利用者が少ない今のうちに、完全に移す。移行のための互換の層(どちらの道具でも動く分岐、古い名前の別名)は作らない。替えたら、古い側を消す。
- 本番の反映の経路は、実際のリリースでしか確かめられない。その PR は、仕上げまでをエージェントが行い、merge は依頼者が行う。
- `cf` は、`package.json` に exact で固定した版(`cf` 1.1.0)を使う。版を上げるときは、別の作業にする。
- `vite` は 7 にする。8 では build が通らない。

## 段階

| 段階 | 中身 | 本番への影響 |
| --- | --- | --- |
| 0 | 追跡の issue、この文書、語を数える検査 | なし |
| 1 | vite 6 → 7 | 次のリリースで、画面の資産が vite 7 の build になる |
| 2 | `cloudflare.config.ts` を足す。2 つの設定が同じであることを固定する | 反映の `cf r2 objects` が、この設定を読むようになる |
| 3 | Worker を Vite で build する。CI で dry-run する | なし |
| 4 | 手元の D1 に SQL を流す script | なし |
| 5 | 開発サーバー | なし |
| 6 | メールアドレスを除く書き出し | なし |
| 7 | 設定を読むテスト、テストの土台、型、`miniflare` の版 | `pnpm run build` に型の生成が入る |
| 8 | 手順書と文書 | なし |
| 9 | 本番の経路(`release-steps`、`release-deploy`) | **ある。依頼者が merge する** |
| 10 | 撤去(設定ファイル、パッケージ、監視の Worker、決まりの表) | 監視の Worker は、依頼者が手で反映する |

段階 0〜8 は、本番の反映のスクリプトを変えない。途中の `main` は、いつもリリースできる。

## 語を数える検査

`scripts/wrangler-mentions.test.mjs` は、追跡しているファイルのうち、`wrangler` の語を含むものの一覧を持つ。一覧にないファイルに語が増えると失敗する。**一覧は、減らすだけである。** 語を含まなくなったファイルは、一覧から消す。`pnpm-lock.yaml` は、段階 10 で別に扱う。

**例外は、段階 2 の 4 ファイルだけだった。** 段階 10a で `wrangler.jsonc` と `wrangler.assets.jsonc` を消し、比べる 3 つのうち、`src/worker-config-compare.ts` とそのテストを消し、`src/cloudflare-config.pure.test.ts`(名前を変えた)は Access の値を見る 1 つのテストだけを残した。`cloudflare.config.ts` の語もコメントから消し、4 つとも一覧から外した。ほかのファイルを一覧に足してはならない。

## 受け入れ条件

この設計は、機能の仕様を持たないので、ID を `CFC-AC<番号>` の形でここに付ける。テストの名前の先頭に ID を入れる(`CFC-AC2: Given ...`)。この表は、`wrangler` をなくしたあとの状態の条件である。途中の PR では、`wrangler` が残るあいだ、成り立たないもの(CFC-AC1、CFC-AC10 など)がある。

| ID | 条件 | 確かめるもの |
| --- | --- | --- |
| CFC-AC1 | リポジトリに、`wrangler` のパッケージと、Wrangler の設定ファイルが無い | `pnpm why wrangler` が何も返さない。`git ls-files` |
| CFC-AC2 | `wrangler` の語を含むファイルは、検査が持つ一覧にあるものだけである。一覧は増えない | `scripts/wrangler-mentions.test.mjs` |
| CFC-AC3 | Worker の設定は `cloudflare.config.ts` にあり、本番の名前、account、経路、D1、R2、制限、Access の値を、テストが固定している([リリースの流れの設計](release-flow.md)の REL-AC1 を引き継ぐ) | `scripts/release-flow.test.mjs` |
| CFC-AC4 | 手元の開発サーバーが、`wrangler` なしで起動し、アップロードから viewer、版の origin、表紙までが通る | verify-slide |
| CFC-AC5 | 手元の D1 に、migration の適用と SQL の実行が、`wrangler` なしで行える。100 KB を超える SQL も通る | 純粋な関数のテストと、verify-slide |
| CFC-AC6 | 本番の反映(位置の記録、migration、資産の Worker、本体の Worker)が `cf` で行われ、本番に書く前に build と設定の誤りで止まる。止まった段階が、ログと通知に出る | `scripts/release-deploy.test.mjs`、`scripts/release-steps.pure.test.mjs`。本番では、依頼者のリリース |
| CFC-AC7 | メールアドレスを持つ表を除く書き出し([メールアドレスに触れる場所を限る実装設計](f43-email-handling.md)の F43-AC14)が、`wrangler` なしで動く | `scripts/db-export-without-email.test.mjs` |
| CFC-AC8 | 手順書(Worker を戻す、D1 を戻す、secret、ログ)のコマンドが `cf` のもので、テストが固定している | `src/alerts/runbook.test.ts` |
| CFC-AC9 | `Env` の型が、`cloudflare.config.ts` から生成したもので合う。生成物は、コミットしない | CI の `tsc` |
| CFC-AC10 | テストの `miniflare` の版の決め方が文書にあり、入っている版は 1 つである | `pnpm why miniflare` |

## 未決事項

依頼者の答えがあるまで、エージェントは推奨を答えとして使わない。答えは [#1294](https://github.com/piconic-ai/slide/issues/1294) のコメントに書く。

- 本番の切り替えを、1 回のリリースで行うか、2 回に分けるか。
- `cf deploy` に `--force` を付けるか。
- 「完全になくす」で、`wrangler` の語が残ってよい場所。
- 本番の D1 の書き出し(メールアドレスを除く)の方法。`cf` に D1 の export が無い。
- `package.json` の `deploy` を消してよいか。
- 受け入れ条件の文にある `wrangler` を書き換えてよいか。
- `wrangler` のパッケージと設定ファイルを、いつ外すか。
- 監視の Worker の切り替えを、いつ、だれが行うか。
- 手順書のコマンドを、いつ本番で確かめるか。
