import { messages } from '../site/i18n'
export const listText = messages({
  ja: {
    title: '付箋',
    empty: '付箋はまだありません。スライドを見ながら、付箋を貼れます。',
    noMatch: 'この色の付箋はありません。',
    all: 'すべて',
    gone: '読めなくなりました',
    remove: 'はがす',
    page: (n: number | null) => (n === null ? 'ページなし' : n + ' ページ'),
    signIn: '付箋を見るにはログインしてください。',
  },
  en: {
    title: 'Notes',
    empty: 'You have no notes yet. You can add a note while viewing slides.',
    noMatch: 'You have no notes of this color.',
    all: 'All',
    gone: 'No longer available',
    remove: 'Remove',
    page: (n: number | null) => (n === null ? 'No page' : 'Page ' + n),
    signIn: 'Sign in to see your notes.',
  },
})
