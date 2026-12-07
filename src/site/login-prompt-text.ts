import { messages } from './i18n'

/** The actions that ask a reader who is not signed in to sign in first. */
export type LoginPromptKind =
  | 'follow'
  | 'follow-community'
  | 'mute'
  | 'report'
  | 'sticky'
  | 'card'

export const loginPromptText = messages({
  ja: {
    sticky: {
      title: '付箋を貼るには、ログインしてください',
      body: '付箋はあなたのアカウントに保存され、あなただけが読めます。',
    },
    follow: {
      title: 'フォローするには、ログインしてください',
      body: 'ログインすると、フォローした人が新しいスライドを公開したときに、ヘッダーのベルのお知らせで受け取れます。トップの「フォロー」のタブにも並びます。',
    },
    'follow-community': {
      title: 'フォローするには、ログインしてください',
      body: 'ログインすると、フォローしたコミュニティに新しいスライドが入ったときに、ヘッダーのベルのお知らせで受け取れます。トップにも並びます。',
    },
    mute: {
      title: 'ミュートするには、ログインしてください',
      body: 'ログインすると、この作者のスライドを、あなたに表示される一覧から外せます。ほかの読者の画面は変わりません。',
    },
    report: {
      title: '通報するには、ログインしてください',
      body: 'ログインすると、読者をだます内容や迷惑なスライドを、運営に通報できます。通報した人がだれかは、運営の一覧にも出ません。',
    },
    continue: 'ログインして続ける',
    close: '閉じる',
  },
  en: {
    sticky: {
      title: 'Sign in to stick a note',
      body: 'Your notes are saved in your account. Only you can read them.',
    },
    follow: {
      title: 'Sign in to follow',
      body: 'Once you sign in, you get a notification when someone you follow publishes new slides, and their latest appear in the “Following” tab of your top page.',
    },
    'follow-community': {
      title: 'Sign in to follow',
      body: 'Once you sign in, you get a notification when a new slide comes into a community you follow, and it also appears on your top page.',
    },
    mute: {
      title: 'Sign in to mute',
      body: 'Once you sign in, you can take this author’s slides off your lists. Other readers see no change.',
    },
    report: {
      title: 'Sign in to report',
      body: 'Once you sign in, you can report slides that deceive readers or are abusive. Who reported is not shown, even in the operators’ list.',
    },
    continue: 'Sign in to continue',
    close: 'Close',
  },
})
