import { messages } from '../site/i18n'

export const cardText = messages({
  ja: {
    title: '読了カード',
    memo: '付箋に自分だけのメモ',
    saved: '保存しました',
    follow: 'フォロー',
    followName: (handle: string) => '@' + handle + ' をフォロー',
    share: '共有する',
  },
  en: {
    title: 'Reading card',
    memo: 'A private note for yourself',
    saved: 'Saved',
    follow: 'Follow',
    followName: (handle: string) => 'Follow @' + handle,
    share: 'Share',
  },
})
