import { messages } from '../site/i18n'

export const stickyText = messages({
  ja: {
    label: '付箋',
    title: (page: number | null) =>
      page === null ? 'このスライドに付箋を貼る' : page + ' ページに付箋を貼る',
    memo: 'メモ（任意・1000文字以内）',
    placeholder: '付箋に自分だけのメモ',
    palette: '付箋の色',
    colors: { red: '赤', orange: '橙', yellow: '黄', green: '緑', navy: '紺' },
    stick: '貼る',
    close: '閉じる',
    done: '貼りました',
    error: '付箋を貼れませんでした。もう一度お試しください。',
    tooLong: 'メモは 1000 文字以内にしてください。',
    forbidden: 'このアカウントでは、付箋を貼れません。',
  },
  en: {
    label: 'Sticky note',
    title: (page: number | null) =>
      page === null
        ? 'Stick a note on these slides'
        : 'Stick a note on page ' + page,
    memo: 'Memo (optional, up to 1000 characters)',
    placeholder: 'Write a private memo',
    palette: 'Note color',
    colors: {
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      navy: 'Navy',
    },
    stick: 'Stick',
    close: 'Close',
    done: 'Stuck',
    error: 'Could not stick the note. Please try again.',
    tooLong: 'Keep the memo within 1000 characters.',
    forbidden: 'This account cannot stick notes.',
  },
})
