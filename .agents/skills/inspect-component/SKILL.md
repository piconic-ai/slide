---
name: inspect-component
description: components/ の 'use client' の部品を変える前後と、表示が更新されない・イベントが効かない・値が古いままといった部品の不具合を調べるときに、bf debug で signal・memo・DOM の対応を読み、変更の影響を差分で確かめる。部品の TSX を編集する、部品の不具合を直す、と決めたときに使う。お試しの skill である。
---

# 部品を調べてから変える(お試し)

`bf debug` は、部品のソースを静的に読み、signal・memo・props・DOM の対応を示す。この skill は、編集の前に対応を読み、編集の後に差分で影響を確かめる手順である。

これはお試しである。目的は、`bf debug` が部品の変更と不具合の調査に役立つかを確かめることにある。手順の最後で、役立ったかどうかを PR に記録する(「記録する」)。

コマンドは自分の worktree の root で、`pnpm install --frozen-lockfile` のあとに実行する。依存がないと、`bf` は設定を読めず、部品を見つけられない。`pnpm exec bf` が動かないときは `node_modules/.bin/bf` を使う。以下の `$OUT` は、自分の scratchpad の中に決めたディレクトリを指す。

## 1. 変える前に読む

```sh
pnpm exec bf debug summary <部品>
pnpm exec bf debug graph <部品>
pnpm exec bf debug events <部品>
```

- 出力は `head` や `tail` で切らずに、全部読む。`graph` の依存関係の図は、出力の後半にある。長いときは `--json` を付けて、`jq` で要る項目だけを取り出す。
- `events` は、イベントハンドラーごとに、どの setter を呼び、どの表示が更新されるかを示す。操作から表示までの道筋は、ここで読むのが早い。
- 一覧(`.map(...)`)を持つ部品は、`bf debug loops <部品>` で、どの要素のどの属性が、どの値から作られるかも読む。
- 変える部分が、どの signal・memo を読み、どの表示(`s0` などの slot、属性、子の部品の prop)を更新するかを、編集の前に書き出す。

変える前の対応を保存する。行番号は編集で動くので、位置の情報を除く。

```sh
pnpm exec bf debug graph <部品> --json \
  | jq 'walk(if type=="object" then del(.loc, .sourceFile) else . end)' > $OUT/before.json
```

## 2. 変えた後に、差分で確かめる

まず、`main` との構造の差を数で見る。`--diff` は、指定した git の ref と、いまの作業中のファイルとを比べる(commit していない変更も含む)。

```sh
pnpm exec bf debug profile <部品> --diff origin/main
```

- `+2 subscriptions` や `fan-out 2→3`(signal `active` に依存する表示が 2 から 3 に増えた)のように、依存の数の増減が出る。増えたときは `⚠ reactivity regressed` が付く。増えること自体は誤りではないが、意図した増え方かを確かめる。
- 数しか出ないので、どの表示が増えたかは、次の `graph` の差分で読む。

```sh
pnpm exec bf debug graph <部品> --json \
  | jq 'walk(if type=="object" then del(.loc, .sourceFile) else . end)' > $OUT/after.json
diff -u $OUT/before.json $OUT/after.json
```

- 差分が、1 で書き出した意図と合うかを確かめる。意図しない consumer の増減(ほかの表示が新しく signal に依存する、依存が消える)があれば、編集に戻る。
- 差分が空になるのは、依存関係が変わらないときである。依存を変えたつもりなら、編集を見直す。ハンドラーが渡す値や、計算の中身だけを変えたときは、依存関係は変わらず、`graph` にも現れないので、動作で確かめる。

## 3. 不具合を調べる

表示が更新されない、イベントが効かないときは、次の順で候補を絞る。

1. `bf debug events <部品>` で、その操作のハンドラーが、期待する表示を `updates` に挙げているかを見る。一覧の中の表示なら、`bf debug loops <部品>` で、その要素が何の値から作られるかを見る。
2. `bf debug why-update <部品> <表示>` で、その表示(`s0` などの slot、属性名、`子の部品.prop`)を更新する signal と prop を見る。
3. `bf debug trace <部品> <signal>` で、その signal の変化がどこまで伝わるかを見る。

`bf debug` は、ソースから読んだ対応しか示さない。次のことは図に現れない。

- 条件の中でだけ signal を読む effect。たとえば `slider?.style.setProperty('--p', progress())` は、`slider` がないと `progress` を読まず、依存が登録されない。それでも図は、常に依存するように示す。
- 値が二度書かれる、生成された印がぶつかる、属性名が違う(`readonly` と `readOnly`)といった、実行時や生成されたコードの不具合。

`bf debug profile <部品> --scenario auto` は、部品を実際に動かして測るが、slide の多くの部品では動かない(拡張子のない import を解決できない、props や文脈がないと描けない、など)。使わない。

図の上で問題が見つからなければ、ブラウザで不具合を再現し、`public/components/` の生成されたコードを読む(`pnpm build` で生成される。手で編集しない)。画面での確かめ方は `verify-slide` skill にある。

## 4. 記録する

PR の本文の「確かめたこと」に、次の 1 行を書く。お試しの評価に使う。

```
bf debug: <使ったコマンド>。<分かったこと>。判断を<変えた / 確かめただけ / 役立たなかった>。
```

- 「変えた」は、出力を読んで、直す場所や方針が変わったとき。
- 「確かめただけ」は、思っていたとおりだと確かめたとき。
- 「役立たなかった」は、原因が図に現れず、ブラウザや生成されたコードで見つけたとき。何が図に無かったかも書く。

この skill の手順が合わなかったところは、PR の本文か、依頼者への報告に書く。
