import { messages } from '../site/i18n'

const tabJa = (page: number) => page + ' ページの付箋を開く'
const tabEn = (page: number) => 'Open the note on page ' + page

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
        : pages.join('・') + ' ページの付箋を開く',
    list: (n: number) => 'このスライドの付箋 ' + n + ' 枚',
    noPage: 'ページなし',
    edit: '直す',
    remove: '削除',
    removed: '削除しました',
    deleteNote: '付箋を削除',
    noteDeleted: '付箋を削除しました',
    undo: '元に戻す',
    deleteFailed: '付箋を削除できませんでした。',
    save: '保存',
    cancel: 'キャンセル',
    loadError: '付箋を読み込めませんでした。',
    changeError: '変更を保存できませんでした。',
    label: '付箋',
    title: (page: number | null) =>
      page === null ? 'このスライドに付箋を貼る' : page + ' ページに付箋を貼る',
    memo: 'メモ（任意・300文字以内）',
    placeholder: '付箋に自分だけのメモ',
    palette: '付箋の色',
    colors: { red: '赤', orange: '橙', yellow: '黄', green: '緑', navy: '紺' },
    memoLabel: 'メモ',
    close: '閉じる',
    savedShort: '保存しました',
    error: '付箋を貼れませんでした。もう一度お試しください。',
    tooLong: 'メモは 300 文字以内にしてください。',
    forbidden: 'このアカウントでは、付箋を貼れません。',
    changeForbidden: 'このアカウントでは、付箋を変更できません。',
    gone: 'この付箋は、すでに削除されています。',
    editing: (label: string) => label + 'の付箋を編集しています',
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
        : 'Open the notes on pages ' + pages.join(', '),
    list: (n: number) => 'Notes on these slides (' + n + ')',
    noPage: 'No page',
    edit: 'Edit',
    remove: 'Delete',
    removed: 'Deleted',
    deleteNote: 'Delete note',
    noteDeleted: 'Note deleted',
    undo: 'Undo',
    deleteFailed: 'Could not delete the note.',
    save: 'Save',
    cancel: 'Cancel',
    loadError: 'Could not load notes.',
    changeError: 'Could not save the change.',
    label: 'Sticky note',
    title: (page: number | null) =>
      page === null
        ? 'Stick a note on these slides'
        : 'Stick a note on page ' + page,
    memo: 'Memo (optional, up to 300 characters)',
    placeholder: 'Write a private memo',
    palette: 'Note color',
    colors: {
      red: 'Red',
      orange: 'Orange',
      yellow: 'Yellow',
      green: 'Green',
      navy: 'Navy',
    },
    memoLabel: 'Memo',
    close: 'Close',
    savedShort: 'Saved',
    error: 'Could not stick the note. Please try again.',
    tooLong: 'Keep the memo within 300 characters.',
    forbidden: 'This account cannot stick notes.',
    changeForbidden: 'This account cannot change notes.',
    gone: 'This note was already deleted.',
    editing: (label: string) => 'Editing the note: ' + label,
  },
})
