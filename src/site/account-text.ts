import { messages } from './i18n'

export const accountText = messages({
  ja: {
    activity: 'アクティビティ',
    signIn: 'ログイン',
    upload: 'アップロード',
    decks: 'スライドの管理',
    communities: 'コミュニティの管理',
    notifications: 'お知らせ',
    // {count} is replaced by the number of unread notifications.
    unread: 'お知らせ({count})',
    menu: 'メニュー',
    profile: 'プロフィール',
    settings: '設定',
    logout: 'ログアウト',
  },
  en: {
    activity: 'Activity',
    signIn: 'Sign in',
    upload: 'Upload',
    decks: 'Your slides',
    communities: 'Your communities',
    notifications: 'Notifications',
    unread: 'Notifications ({count})',
    menu: 'Menu',
    profile: 'Profile',
    settings: 'Settings',
    logout: 'Sign out',
  },
})
