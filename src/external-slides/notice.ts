import { z } from 'zod'
import { messages } from '../site/i18n'

export const ownershipDisputePath = (deckId: string) =>
  '/reports/authorship/' + encodeURIComponent(deckId)

export const registrationNotice = z.enum([
  'url_invalid',
  'url_scheme',
  'url_credentials',
  'url_not_public',
  'url_too_long',
  'claimed',
  'new_author_limit',
  'daily_starts_exceeded',
  'not_allowed',
])
export type RegistrationNotice = z.infer<typeof registrationNotice>

/** Why a registration was refused, as the registration gives it. */
export type RegistrationRefusal =
  | { kind: Exclude<RegistrationNotice, 'claimed' | 'new_author_limit'> }
  | { kind: 'claimed'; id: string }
  | { kind: 'new_author_limit'; availableAt: number | null }

/** The list of slides, saying why the registration was refused. */
export function registrationNoticePath(refusal: RegistrationRefusal) {
  const query = new URLSearchParams({ registration: refusal.kind })
  if (refusal.kind === 'claimed') query.set('claim', refusal.id)
  if (refusal.kind === 'new_author_limit' && refusal.availableAt !== null)
    query.set('available', String(refusal.availableAt))
  return '/my/slides?' + query
}

/**
 * When a new author refused at the limit may register again (seconds), read
 * from the address the refusal led to; undefined when it names no time.
 */
export function parseAvailableAt(
  value: string | undefined,
): number | undefined {
  const seconds = Number(value)
  return value !== undefined && Number.isSafeInteger(seconds) && seconds > 0
    ? seconds
    : undefined
}

export const registrationWords = messages({
  ja: {
    url_not_public:
      '公開されている資料の URL ではありません。ドットを含むドメイン名の URL を入力してください。',
    url_invalid: '資料の URL を確認してください。',
    url_scheme: '資料の URL は http または https で入力してください。',
    url_credentials: 'ユーザー名やパスワードを含む URL は登録できません。',
    url_too_long: '資料の URL が長すぎます。',
    claimed: 'この資料は、ほかの作者がすでに登録しています。',
    new_author_limit: '今日はこれ以上、新しいスライドを置けません。',
    daily_starts_exceeded:
      '直近24時間にスライドを置き始められる回数に達しました。',
    not_allowed: 'このアカウントではスライドを置けません。',
    dispute: 'この資料の作者として異議を申し立てる',
    issued:
      'この資料には、確認コードを発行済みです。配布元の資料の説明文にコードを書き足したら、申し立ての画面で「確かめる」を押してください。',
    resume: '異議申し立ての続きへ',
  },
  en: {
    url_not_public:
      'This is not a public document URL. Enter a URL with a dotted domain name.',
    url_invalid: 'Check the document URL.',
    url_scheme: 'Enter an HTTP or HTTPS document URL.',
    url_credentials: 'Remove the username and password from the document URL.',
    url_too_long: 'The document URL is too long.',
    claimed: 'Another author has already registered this document.',
    new_author_limit: 'You have reached the daily limit for new authors.',
    daily_starts_exceeded:
      'You have reached the upload start limit for the last 24 hours.',
    not_allowed: 'This account cannot add slides.',
    dispute: 'Dispute ownership of this document',
    issued:
      'You already issued a verification code for this document. Once it is in the description of the original document, press “Check” on the dispute page.',
    resume: 'Continue your dispute',
  },
})
