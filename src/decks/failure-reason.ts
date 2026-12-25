import { messages, type Lang } from '../site/i18n'

const labels = messages({
  ja: {
    reasons: {
      too_many_files: 'ファイル数が一版の上限を超えています',
      file_too_large: '一ファイルの上限を超えるファイルがあります',
      deployment_too_large: '一版の合計サイズが上限を超えています',
      author_bytes_exceeded: '保存できる合計サイズの上限を超えています',
      daily_starts_exceeded: '24時間のアップロード開始回数の上限に達しました',
    },
  },
  en: {
    reasons: {
      too_many_files: 'More files than one version may have',
      file_too_large: 'A file exceeds the size limit for one file',
      deployment_too_large: 'The version is larger in total than allowed',
      author_bytes_exceeded: 'Your stored files exceed the total allowed',
      daily_starts_exceeded: 'Reached the limit of uploads started in 24 hours',
    },
  },
})

/** A failure reason in words; a reason this version does not know shows as is. */
export function reasonLabel(reason: string, lang: Lang): string {
  const { reasons } = labels[lang]
  return Object.hasOwn(reasons, reason)
    ? reasons[reason as keyof typeof reasons]
    : reason
}
