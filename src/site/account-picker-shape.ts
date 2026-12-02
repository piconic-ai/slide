import { messages } from './i18n'

export const pickerText = messages({
  ja: {
    options: 'アカウント候補',
    empty: '該当するアカウントが見つかりません。',
    failed: '候補を取得できませんでした。もう一度入力してください。',
    profile: 'プロフィールを見る ↗',
    newTab: '別のタブでプロフィールを見る',
  },
  en: {
    options: 'Matching accounts',
    empty: 'No matching accounts.',
    failed: 'Could not load accounts. Try entering the handle again.',
    profile: 'View profile ↗',
    newTab: 'View profile in a new tab',
  },
})

export type PickerAccount = Readonly<{
  userId: string
  handle: string
  name: string | null
  avatarUrl: string | null
}>

function isPickerAccount(input: unknown): input is PickerAccount {
  if (typeof input !== 'object' || input === null) return false
  const account = input as Record<string, unknown>
  return (
    typeof account.userId === 'string' &&
    typeof account.handle === 'string' &&
    /^[a-z0-9][a-z0-9-]{0,38}$/.test(account.handle) &&
    (account.name === null || typeof account.name === 'string') &&
    (account.avatarUrl === null ||
      (typeof account.avatarUrl === 'string' &&
        /^\/avatars\/[a-zA-Z0-9_-]+(?:\?v=[a-z0-9]+)?$/.test(
          account.avatarUrl,
        )))
  )
}

export function readPickerAccounts(input: unknown): PickerAccount[] {
  if (!Array.isArray(input) || !input.every(isPickerAccount))
    throw new Error('Invalid account search response')
  return input
}
