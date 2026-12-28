import { messages } from '../site/i18n'

const tabJa = (page: number) => page + ' ページの付箋へ'
const tabEn = (page: number) => 'To the note on page ' + page

export const stickyText = messages({
  ja: {
    actions: '付箋の操作',
    copied: 'コピーしました',
    copyFailed: 'コピーできませんでした',
    tab: tabJa,
    tabs: (pages: readonly number[]) =>
      pages.length === 1
        ? tabJa(pages[0])
        : pages.join('・') + ' ページの付箋へ',
    yours: 'あなたの付箋',
    putAway: '付箋をしまう',
    bringOut: '付箋を出す',
    marked: 'マーカー付き',
    edit: '編集',
    mark: 'マーカーを引く',
    unmark: 'マーカーを外す',
    copyNote: 'コピー',
    noMemo: 'メモのない付箋',
    remove: '削除',
    noteDeleted: '付箋を削除しました',
    undo: '元に戻す',
    deleteFailed: '付箋を削除できませんでした。',
    changeError: '変更を保存できませんでした。',
    label: '付箋',
    byKey: '付箋を貼る(M)',
    stick: '貼る',
    keep: '保存',
    editing: '付箋を編集する',
    page: (page: number) => page + ' ページ',
    draftGone: '書きかけの付箋を消しました',
    title: (page: number | null) =>
      page === null ? 'このスライドに付箋を貼る' : page + ' ページに付箋を貼る',
    placeholder: '付箋に自分だけのメモ',
    memoLabel: 'メモ',
    close: '閉じる',
    savedShort: '保存しました',
    error: '付箋を貼れませんでした。もう一度お試しください。',
    forbidden: 'このアカウントでは、付箋を貼れません。',
    changeForbidden: 'このアカウントでは、付箋を変更できません。',
    gone: 'この付箋は、すでに削除されています。',
    there: 'ほかの画面で書いたメモがあったので、上に足しました。',
    full: '1 つのスライドに貼れる付箋は、200 枚までです。',
  },
  en: {
    actions: 'Note actions',
    copied: 'Copied',
    copyFailed: 'Could not copy text',
    tab: tabEn,
    tabs: (pages: readonly number[]) =>
      pages.length === 1
        ? tabEn(pages[0])
        : 'To the notes on pages ' + pages.join(', '),
    yours: 'Your notes',
    putAway: 'Put notes away',
    bringOut: 'Show notes',
    marked: 'Marked',
    edit: 'Edit',
    mark: 'Add marker',
    unmark: 'Remove marker',
    copyNote: 'Copy',
    noMemo: 'A note without a memo',
    remove: 'Delete',
    noteDeleted: 'Note deleted',
    undo: 'Undo',
    deleteFailed: 'Could not delete the note.',
    changeError: 'Could not save the change.',
    label: 'Note',
    byKey: 'Stick a note (M)',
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
    memoLabel: 'Memo',
    close: 'Close',
    savedShort: 'Saved',
    error: 'Could not stick the note. Please try again.',
    forbidden: 'This account cannot stick notes.',
    changeForbidden: 'This account cannot change notes.',
    gone: 'This note was already deleted.',
    there: 'You had written another memo here. It is above this one.',
    full: 'You can stick up to 200 notes on the same slides.',
  },
})
