# 自分がしたことの、日ごとの並びの実装設計

仕様は [自分がしたことを、日ごとに振り返る](../features/f54-activity.md)。画面は `/my/activity`、続きの日は `GET /api/activity/days` が返す。どちらも本人だけのもので、`Cache-Control: private, no-store` を付ける。

## ファイル

| ファイル | すること |
| --- | --- |
| `src/activity/activity.ts` | 絞り込み、日ごとの並び、日付の横の集まりの名前を決める。純粋 |
| `src/activity/query.ts` | URL の `kind`、`q`、`days` を読み、書く。純粋 |
| `src/activity/day-view.ts` | 1 日分を、画面と API が渡す形(JSON)にする。純粋 |
| `src/activity/day-shape.ts` | 表紙の列の数と、読む画像の大きさを決める。純粋 |
| `src/activity/activity-store.ts` | 付箋、公開したスライドと記事、フォロー、集まりの名前を D1 から読む |
| `components/ActivityDays.tsx` ほか | 1 日を `ActivityDay`、1 本を `ActivitySlide`、メモを `ActivityMemo` が描く。`ActivityHead` は、見出し、検索、種類の行 |

## 読み方

したことを全部読んでから、日ごとに並べ、10 日分を返す。日の並びも、集まりの名前も、検索も、全部を見ないと決まらないためである。問い合わせは、どれも本人の行から始まる。付箋は、書き出しと MCP も使う `listStickyNotesOfUser` で読む。外部のスライドの付箋は、URL ごとに問い合わせが増える。何千枚にもなって遅くなったら、先に日を数えてから、その範囲だけを読む形に替える。

## 決めたこと

- **日の区切りは日本時間**(F54-AC3)。`src/share/dates.ts` の `dayKey` を使う。D1 の `date()` は UTC なので使わない。
- **画面と続きは、同じ部品が描く**。サーバーは HTML ではなく 1 日分の JSON を渡す。続きの日のメモにも、マーカーを付けられる必要があるためである。
- **出した日数は URL に残す**(`days`。F54-AC12)。スライドから戻ると、同じ日数を読み直すので、同じ場所が見える。
- **運営が非表示にしたスライドは、ブラウザーに何も渡さない**(F54-AC14)。外部のスライドは、URL にも題名が入っていることがあるので、URL も渡さない。行の見分けには、付箋の ID を使う。
- **マーカーは、押した順に 1 つずつ保存する**(`src/site/save-in-turn.ts`)。続けて押しても、最後の状態が残る。
