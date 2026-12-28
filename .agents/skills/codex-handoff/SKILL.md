---
name: codex-handoff
description: slide の実装を Codex に小さく渡し、差分を確かめて取り込む。brief の書き方、step の渡し方、読ませる量の抑え方を決める。dev-loop や perf-loop で実装を Codex に任せるとき、「Codex で実装して」と言われたときに使う。計画、検証、git、GitHub の操作は Codex に渡さない。
---

# Codex に実装を渡す

あなた(Claude)は計画し、小さく渡し、差分を確かめ、取り込むかを決める。コードを書くのは Codex である。Claude の token を抑えるためである。ただし、Codex に多くを読ませると、その分の token と時間が Codex の側でかかる。brief で、読む範囲を狭く指す。

## 分担

| すること | だれが |
| --- | --- |
| 計画(変えるもの、ファイル、作らないもの)、step への分割 | 自分 |
| ファイルの編集。純粋なテストを書いて走らせる(`pnpm test:pure <ファイル>`) | Codex |
| `pnpm build`、統合・ブラウザーテスト(`pnpm test <ファイル>`)、`tsc`、`pnpm format:check`、`pnpm lint`、ローカルのサーバー | 自分(Codex の sandbox は 127.0.0.1 で listen できない) |
| git(commit を分ける、push)、gh(issue、PR、返信、merge) | 自分(worktree の `.git` はメインの checkout にあり、sandbox の外である) |
| 結果の判定、レビューの指摘を直すかの判断 | 自分。Codex に、自分の結果を判定させない |

## Codex の動かし方(2026-12-18 に plugin 1.0.6 で確かめた。使う前に、自分でも確かめる)

- `codex:rescue`(`codex:codex-rescue` agent)は使わない。この環境では Codex が read-only で始まり、何も編集しなかった(2026-12-11)。companion を直接呼ぶ。
- companion は `~/.claude/plugins/cache/openai-codex/codex/<版>/scripts/codex-companion.mjs` にある。`ls` で版を確かめ、以後は絶対パスで書く(下では `$CODEX`)。
- 使い方は、サブコマンドなしの `node $CODEX --help` で出る。`task` に `--help` を付けない(その文字を依頼として実行してしまう)。
- モデルは指定しない(`~/.codex/config.toml` の既定を使う)。

```sh
node $CODEX setup                                  # Codex が使えるか
node $CODEX task --write --cwd <worktree の絶対パス> --prompt-file <brief の絶対パス>
node $CODEX task --write --cwd <worktree> --resume-last --prompt-file <直しの brief>   # 同じ step の続き
node $CODEX status --cwd <worktree>                # 動いている job と、その id
node $CODEX cancel <job-id> --cwd <worktree>       # 止める
```

`task` は、Bash の `run_in_background` で走らせ、終わりの通知を待つ。出力が Codex の報告である。待つ間、固定の時間を sleep して見に行かない。

## brief(scratchpad に書く。30 行まで)

中身を写さず、リポジトリのパスで指す。読む範囲は、ファイル全体ではなく、節の見出し、関数やルートの名前、行の範囲で指す。

- **`AGENTS.md` を指さない。** Codex は起動時に `AGENTS.md` を読み込んでいる。brief に「`AGENTS.md` を読む」と書かず、その決まりも写さない。過去のログでは、Codex は `AGENTS.md` と `docs/dev/architecture.md` を開き直しており、Codex が読んだファイルの量の約 17% を占めていた(#1521)。
- **設計の決まりは節で指す。** `docs/dev/architecture.md` は、作業に関係する節の見出し(「層」「どの層で確かめるか」など)だけを「読むもの」に書く。
- **大きいファイルは名前で指す。** `src/site/page-style.ts`(3,600 行)、`src/share/routes.ts`、`src/pages/script.ts`、`public/share.js` のように大きいファイルは、関数・ルートの名前か行の範囲を書く。

```text
AGENTS.md は読み込み済み。開き直さない。下の「読むもの」に挙げた範囲だけを読む。
目的: <1 文。どの受け入れ条件の、どの動作か>
読むもの: <パスと、節の見出し・関数の名前・行の範囲を 2〜4 個>
変えてよいファイル: <一覧。これ以外は触らない>
すること: <3〜6 行>
作らないもの: <具体的に。設定の口、フラグ、fallback、ほかの画面への展開、ついでの整理、文書>
テスト: <ファイルと、Given-When-Then の題名(ID 付き)>。走らせるのは pnpm test:pure <ファイル> と
  node_modules/.bin/oxlint <変えたファイル> だけ
しないこと: git の操作、サーバーの起動、pnpm build、pnpm test、依存の追加、
  既存のテストの期待値の変更、検査の KNOWN への追加
計画の外のものが要ると思ったら、作らずに止まり、理由を報告する
報告(10 行まで): 変えたファイル、走らせたコマンドと結果、迷った点
```

## step を 1 つ渡す(毎回この順)

1. 【自分】step を決める。大きさは commit 1 つ分(1 つの動作と、そのテスト)。brief を書く。
2. 【自分】worktree に未 commit の変更がないことを見る(`git status --short`)。こうすると、あとの差分がこの step だけになる。
3. 【Codex】`task --write` を background で走らせる。Codex の task は同時に 1 つ。その間、自分は重い処理を走らせず、同じものを自分で実装しない。次の step の計画を書くか、GitHub を読む。
4. 【自分】途中で様子を見るときは、`git status --short` と `node $CODEX status` だけを見る。一覧の外のファイルが増えていたら、または 30 分(初期値)たっても終わらなければ、`cancel` して 6 へ。
5. 【自分】終わったら、報告、`git status --short`、`git diff --stat`、`git diff` の順に読む。ファイルを開いて読み直さない。次を確かめる。
   - 変えてよいファイルの外に触れていない。「作らないもの」を作っていない(頼んでいない引数、抽象、環境変数、分岐、文書も含む)。
   - テストを弱めていない。`KNOWN` に足していない。
   - テストは、外から見える結果を確かめ、題名に ID がある。
6. 【自分】逸れていたら、計画の外の変更は残さない。「ついでに良くなった」変更も戻す(要るなら、別の step か issue にする)。小さければ自分で戻し(`git checkout -- <ファイル>`、足されたファイルを消す)、大きければ、消すものを名指しした brief を `--resume-last` で渡す。同じ step の直しが 2 回を超えたら、step が大きすぎるので、分け直す。
7. 【自分】確かめる。`pnpm format:check`(整形の差は、自分で oxfmt を掛ける)、`pnpm lint`、要るなら `pnpm build`、関係する統合・ブラウザーテスト、`tsc`。Codex の「通った」を根拠にせず、push の前に、関係するテストを自分で 1 度走らせる。失敗は、落ちた assertion と前後の数行だけを `--resume-last` で返す。
8. 【自分】commit する(1 つの動作とそのテストで 1 commit。文は英語)。

## token を抑える

- 数行で済む直し(整形、名前、1 か所の条件、レビューの小さな指摘)は、自分で直してよい。brief を書くより安いときだけである。それより大きい実装を、自分で書かない。
- 1 つの step で足すファイルを小さく保つ(新しいファイルは、差分が全文になる)。
- 広い調査(どこで何を呼んでいるか)は、`--write` なしの `task` で Codex に頼み、パスと行の一覧だけを返させてよい。計画は、その結果から自分で書く。
- テストのログと Codex の出力を全部読まない。失敗した箇所だけを読む。
