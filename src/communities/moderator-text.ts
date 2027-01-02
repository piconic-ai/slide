import { messages } from '../site/i18n'

const MODERATOR_NOTICES = [
  'moderator-added',
  'moderator-already',
  'moderator-removed',
  'moderator-unknown',
  'moderator-absent',
] as const
export type ModeratorNotice = (typeof MODERATOR_NOTICES)[number]

/** Whether a notice tells of something that was done. */
export const isDone = (notice: ModeratorNotice | undefined) =>
  notice === 'moderator-added' || notice === 'moderator-removed'

/** What became of an appointment, as an address or an answer names it. */
export const moderatorNoticeOf = (value: unknown) =>
  MODERATOR_NOTICES.find((notice) => notice === value)

export const moderatorText = messages({
  ja: {
    notices: {
      'moderator-added': 'モデレーターに任命しました。',
      'moderator-removed': 'モデレーターの任命を解除しました。',
      'moderator-already': 'すでにモデレーターに任命されています。',
      'moderator-unknown':
        '選択したアカウントを確認できません。検索し直してください。',
      'moderator-absent': 'この人はモデレーターに任命されていません。',
    } satisfies Record<ModeratorNotice, string>,
    failed: '更新できませんでした。もう一度お試しください。',
    title: 'モデレーター',
    scope:
      'モデレーターは、このコミュニティの回で外部スライドの追加・編集・取り外しができます。',
    handle: '任命するアカウントのハンドル',
    appoint: '任命する',
    none: 'まだいません',
    remove: '解除する',
    confirm: '任命を解除する',
    removeNote: (handle: string) =>
      `@${handle} のモデレーターの任命を解除します。掲載済みの資料は残ります。`,
  },
  en: {
    notices: {
      'moderator-added': 'Moderator appointed.',
      'moderator-removed': 'Moderator removed.',
      'moderator-already': 'This account is already a moderator.',
      'moderator-unknown':
        'The selected account could not be verified. Search for it again.',
      'moderator-absent': 'This account is not a moderator.',
    } satisfies Record<ModeratorNotice, string>,
    failed: 'Could not update moderators. Please try again.',
    title: 'Moderators',
    scope:
      'Moderators can add, edit, and remove external slides for this community’s gatherings.',
    handle: 'Account handle',
    appoint: 'Appoint moderator',
    none: 'None yet',
    remove: 'Remove',
    confirm: 'Remove moderator',
    removeNote: (handle: string) =>
      `Remove @${handle} as a moderator? Previously listed slides will stay.`,
  },
})
