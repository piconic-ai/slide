import { messages } from '../site/i18n'

const tabJa = (page: number) => page + ' ページの付箋へ'
const tabEn = (page: number) => 'To the note on page ' + page

export const stickyText = messages({
  ja: {
    actions: '付箋の操作',
    copy: 'テキストをコピー',
    copied: 'コピーしました',
    copyFailed: 'コピーできませんでした',
    tab: tabJa,
    tabs: (pages: readonly number[]) =>
      pages.length === 1
        ? tabJa(pages[0])
        : pages.join('・') + ' ページの付箋へ',
    yours: 'あなたの付箋',
    marked: 'マーカー付き',
    edit: '編集',
    mark: 'マーカーを引く',
    unmark: 'マーカーを外す',
    copyNote: 'コピー',
    noMemo: 'メモのない付箋',
    remove: '削除',
    deleteNote: '付箋を削除',
    noteDeleted: '付箋を削除しました',
    undo: '元に戻す',
    deleteFailed: '付箋を削除できませんでした。',
    loadError: '付箋を読み込めませんでした。',
    changeError: '変更を保存できませんでした。',
    label: '付箋',
    stick: '貼る',
    keep: '保存',
    editing: '付箋を編集する',
    page: (page: number) => page + ' ページ',
    draftGone: '書きかけの付箋を消しました',
    title: (page: number | null) =>
      page === null ? 'このスライドに付箋を貼る' : page + ' ページに付箋を貼る',
    placeholder: '付箋に自分だけのメモ',
    palette: '付箋の色',
    colors: { red: '赤', orange: '橙', yellow: '黄', green: '緑', navy: '青' },
    memoLabel: 'メモ',
    close: '閉じる',
    savedShort: '保存しました',
    error: '付箋を貼れませんでした。もう一度お試しください。',
    tooLong: 'メモは 300 文字以内にしてください。',
    forbidden: 'このアカウントでは、付箋を貼れません。',
    changeForbidden: 'このアカウントでは、付箋を変更できません。',
    gone: 'この付箋は、すでに削除されています。',
  },
  en: {
    actions: 'Note actions',
    copy: 'Copy text',
    copied: 'Copied',
    copyFailed: 'Could not copy text',
    tab: tabEn,
    tabs: (pages: readonly number[]) =>
      pages.length === 1
        ? tabEn(pages[0])
        : 'To the notes on pages ' + pages.join(', '),
    yours: 'Your notes',
    marked: 'Marked',
    edit: 'Edit',
    mark: 'Add marker',
    unmark: 'Remove marker',
    copyNote: 'Copy',
    noMemo: 'A note without a memo',
    remove: 'Delete',
    deleteNote: 'Delete note',
    noteDeleted: 'Note deleted',
    undo: 'Undo',
    deleteFailed: 'Could not delete the note.',
    loadError: 'Could not load notes.',
    changeError: 'Could not save the change.',
    label: 'Note',
    stick: 'Stick',
    keep: 'Save',
    editing: 'Edit the note',
    page: (page: number) => 'Page ' + page,
    draftGone: 'Draft note discarded',
    title: (page: number | null) =>
      page === null
        ? 'Stick a note on these slides'
        : 'Stick a note on page ' + page,
    placeholder: 'Write a private memo',
    palette: 'Note color',
    colors: {
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      navy: 'Blue',
    },
    memoLabel: 'Memo',
    close: 'Close',
    savedShort: 'Saved',
    error: 'Could not stick the note. Please try again.',
    tooLong: 'Keep the memo within 300 characters.',
    forbidden: 'This account cannot stick notes.',
    changeForbidden: 'This account cannot change notes.',
    gone: 'This note was already deleted.',
  },
})
