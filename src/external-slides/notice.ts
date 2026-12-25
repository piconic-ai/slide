import { routeOf } from '@/zero/shared'
import { messages } from '../site/i18n'

export const ownershipDisputePath = (deckId: string) =>
  routeOf('GET /reports/authorship/:deck', { params: { deck: deckId } })

const REGISTRATION_NOTICES = [
  'url_invalid',
  'url_scheme',
  'url_credentials',
  'url_not_public',
  'url_too_long',
  'claimed',
  'new_author_limit',
  'daily_starts_exceeded',
  'not_allowed',
] as const
export type RegistrationNotice = (typeof REGISTRATION_NOTICES)[number]

/** The refusal that an address names, if it names one. */
export const registrationNoticeOf = (value: string | undefined) =>
  REGISTRATION_NOTICES.find((notice) => notice === value)

/** Why a registration was refused, as the registration gives it. */
export type RegistrationRefusal =
  | { kind: Exclude<RegistrationNotice, 'claimed' | 'new_author_limit'> }
  | { kind: 'claimed'; id: string }
  | { kind: 'new_author_limit'; availableAt: number | null }

/** The list of slides, saying why the registration was refused. */
export function registrationNoticePath(refusal: RegistrationRefusal) {
  const query: Record<string, string> = { registration: refusal.kind }
  if (refusal.kind === 'claimed') query.claim = refusal.id
  if (refusal.kind === 'new_author_limit' && refusal.availableAt !== null)
    query.available = String(refusal.availableAt)
  return routeOf('GET /my/slides', { query })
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
    dispute: '作者として異議を申し立てる',
    issued: '確認コードは発行済みです。',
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
    dispute: 'Dispute as the author',
    issued: 'You already issued a verification code.',
    resume: 'Continue your dispute',
  },
})
