import { messages } from '../site/i18n'

export const receiptText = messages({
  ja: {
    title: 'アップロード受領票',
    intro:
      '非公開で送った資料の受領済みファイルを確認できます。アップロードだけでは資料は公開されません。',
    receiptFile: '非公開の受領票 JSON を読み込む',
    credential: 'このアップロード専用の認証情報',
    check: '受領票を確認',
    preview: 'スライドをプレビュー',
    credentialNote:
      '認証情報はこのページ内だけで保持し、アップロード開始から24時間で期限が切れます。このアップロード専用の認証情報であり、ログインとは異なります。',
    prompt:
      'Deployment ID と認証情報、または受領票 JSON で状態を確認してください。',
    previewTitle: '非公開スライドのプレビュー',
    previewNote:
      '現在のプレビューは HTML 単体で完結する資料に対応しています。相対パスの画像・CSS・JS は読み込みません。',
    script: {
      badReceipt: '受領票 JSON を読み込めませんでした。',
      previewFailed:
        'プレビューを読み込めませんでした。認証情報と ready 状態を確認してください。',
      checking: '確認しています…',
      offline: 'サービスに接続できませんでした。もう一度お試しください。',
    },
  },
  en: {
    title: 'Upload receipt',
    intro:
      'Check the received files of slides you uploaded privately. Uploading alone does not publish them.',
    receiptFile: 'Load the private receipt JSON',
    credential: 'Credential for this upload only',
    check: 'Check the receipt',
    preview: 'Preview the slides',
    credentialNote:
      'The credential stays on this page only and expires 24 hours after the upload started. It is for this upload only and is not your sign-in.',
    prompt:
      'Enter the deployment ID and credential, or load the receipt JSON, to check the status.',
    previewTitle: 'Private preview of the slides',
    previewNote:
      'The preview currently supports slides that are a single self-contained HTML file. Images, CSS and JS at relative paths are not loaded.',
    script: {
      badReceipt: 'Could not read the receipt JSON.',
      previewFailed:
        'Could not load the preview. Check the credential and that the version is ready.',
      checking: 'Checking…',
      offline: 'Could not reach the service. Please try again.',
    },
  },
})
