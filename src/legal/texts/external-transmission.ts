import { isEffectiveDate, type TransmissionText } from '../document'

export const translationRevision = {
  // If the release date changes, update this date before publication.
  date: '2026年12月31日',
  summary:
    '自動翻訳のために送る情報に、イベントの題名、コミュニティの名前と紹介文を追記',
} as const

/**
 * The text of the page "External transmission": the first edition, enacted
 * on 2026-11-27. The wording is the operator's. At the operator's request the
 * draft of 2026-11-26 was put into the polite form, and its lead sentence no
 * longer calls the page a draft; any other change of wording is the
 * operator's to decide. The same text, as Markdown, is
 * `../handed-over/external-transmission.md`, and a test compares the two.
 * How to replace it: docs/dev/f34-legal-pages.md.
 */
export const externalTransmission = {
  form: 'transmission',
  title: '外部への送信',
  description:
    'プライバシーポリシー第 6 条に基づき、本サービスがプライバシー情報を送る先と、送る情報と目的を示します。送り先が変わったときは、このページを更新します。',
  columns: ['送り先', '送る情報', '目的', 'その事業者のポリシー'],
  rows: [
    {
      destination: 'Cloudflare, Inc.(米国)',
      information: '本サービスで扱うすべての情報',
      purpose:
        '本サービスの配信と保存、ログインのコードとお知らせのメールの送信、不正な利用を防ぐための確認、公開スライドの各ページの文字、題名、説明、公開した記事の本文、イベントの題名、コミュニティの名前と紹介文を読者の言語に自動で翻訳するための AI(Cloudflare Workers AI)への送信。翻訳のために送った内容は、AI の学習には使われません。',
      policy: {
        label: 'プライバシーポリシー',
        url: 'https://www.cloudflare.com/privacypolicy/',
      },
    },
    {
      destination: 'Automattic Inc.(Gravatar、米国)',
      information: 'メールアドレスから作ったハッシュ値',
      purpose: '顔写真を登録していない登録者の既定の画像の表示',
      policy: {
        label: 'プライバシーポリシー',
        url: 'https://automattic.com/privacy/',
      },
    },
    {
      destination: 'X Corp.(米国)',
      information:
        '読者の IP アドレス、ブラウザー情報、表示言語、投稿 ID、ブラウザーの設定に応じた X の Cookie',
      purpose: '関連リンクに添えた X の投稿の表示',
      policy: {
        label: 'プライバシーポリシー',
        url: 'https://x.com/ja/privacy',
      },
    },
  ],
  note: '本サービスの外で公開されているスライドを表示すると、読者のブラウザーが外部サイトに直接接続し、読者の IP アドレス、端末とブラウザーの種類、言語の設定と、ブラウザーの設定に応じて外部サイトの Cookie が伝わります。',
  // The transmission page keeps its revision history outside the Markdown table.
  history: [
    { date: '2026年11月27日', summary: '制定' },
    {
      date: '2026年12月8日',
      summary: '付箋の取り扱いと外部への送信について追記',
    },
    { date: '2026年12月12日', summary: '自動翻訳のための送信について追記' },
    {
      date: '2026年12月15日',
      summary:
        '外部スライドを表示するときの送信の説明を、画面を挙げない書き方に改め、リファラーと付箋についての記述を削除',
    },
    {
      date: '2026年12月15日',
      summary:
        '自動翻訳のために送る情報に、公開スライドの題名、説明、公開した記事の本文を追記',
    },
    ...(isEffectiveDate(translationRevision.date) ? [translationRevision] : []),
  ],
} as const satisfies TransmissionText
