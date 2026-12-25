/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { NoticeBlock } from '@/components/NoticeBlock'
import { CopyField } from '@/components/CopyField'
import { failureMessage } from '../drops/text'
import { registrationWords } from '../external-slides/notice'
import { messages, type Lang } from '../site/i18n'
import type { ClaimState } from './authorship-check'
import type { CheckResult } from './authorship-paths'

const words = messages({
  ja: {
    title: '資料の作者として異議を申し立てる',
    login: 'ログインして申し立てる',
    intro:
      '次の資料の作者がご自身なら、配布元の資料の説明文に確認コードを書き足してください。',
    switch:
      'slide.community がコードを確認できたら、この資料をご自身の下書きとして登録し直します。',
    steps: [
      '確認コードを発行する',
      '配布元の資料の説明文に、コードを書き足す',
      '「確かめる」を押す',
    ],
    issue: '確認コードを発行する',
    code: '確認コード',
    copy: 'コピー',
    copied: 'コピーしました',
    place:
      '配布元(Speaker Deck など)で資料の説明文を編集し、このコードを書き足して保存してください。説明文が長いと途中で切られることがあるので、先頭に書き足すと確実です。題名や本文に書いたコードは確かめません。',
    check: '確かめる',
    checkAgain: 'もう一度確かめる',
    missing: '配布元の資料の説明文に、確認コードが見つかりませんでした。',
    reasons: 'よくある理由',
    reasonList: [
      '説明文ではない場所(題名、本文、コメントなど)に書いた。',
      '配布元に反映される前に確かめた。保存してから、少し待ってもう一度確かめてください。',
    ],
    request: '運営に確認を頼む',
    wait: (seconds: number) =>
      `配布元を確かめられるのは、1 分に 1 回までです。あと ${seconds} 秒で、もう一度確かめられます。`,
    requested: '運営に確認を頼みました。',
    requestedSteps: [
      '運営が、配布元のページで確認コードを確かめます。確かめ終わるまで、コードを説明文に残しておいてください。',
      '認められると、いまの登録が削除され、この資料をご自身のスライドとして登録できるようになります。',
    ],
    rejected: '運営が申し立てを確認し、退けました。',
    refused:
      '確認コードは見つかりましたが、いまはこの資料を登録できないため、登録を切り替えていません。いまの登録は残っています。',
  },
  en: {
    title: 'Dispute authorship of a document',
    login: 'Sign in to dispute ownership',
    intro:
      'If you are the author of the document below, add a verification code to its description where it is published.',
    switch:
      'When slide.community finds the code, it registers the document again as your draft.',
    steps: [
      'Issue a verification code',
      'Add the code to the description of the original document',
      'Press “Check”',
    ],
    issue: 'Issue verification code',
    code: 'Verification code',
    copy: 'Copy',
    copied: 'Copied',
    place:
      'Edit the description of the document where it is published (such as Speaker Deck), add this code, and save. Long descriptions may be cut, so put the code at the start. Codes in the title or the body are not checked.',
    check: 'Check',
    checkAgain: 'Check again',
    missing:
      'The verification code was not found in the description of the original document.',
    reasons: 'Common reasons',
    reasonList: [
      'The code is somewhere other than the description, such as the title, the body or a comment.',
      'The change has not reached the original page yet. Save it, wait a little and check again.',
    ],
    request: 'Ask the operator to check',
    wait: (seconds: number) =>
      `You can check the original page once a minute. Check again in ${seconds} seconds.`,
    requested: 'You asked the operator to check.',
    requestedSteps: [
      'The operator checks that the code appears on the original page. Keep the code in the description until the check is done.',
      'If the dispute is accepted, the current registration is deleted and you can register this document as your own slide.',
    ],
    rejected: 'The operator reviewed and rejected this dispute.',
    refused:
      'The verification code was found, but you cannot register this document now, so the registration was not switched. The current registration stays.',
  },
})

export const authorshipTitle = (lang: Lang) => words[lang].title

/** The page asking a visitor to sign in before disputing. */
export const authorshipSignInBody = (path: string, lang: Lang) => (
  <>
    <h1>{words[lang].title}</h1>
    <a
      class="button-primary"
      href={routeOf('GET /login', { query: { to: path } })}
    >
      {words[lang].login}
    </a>
  </>
)

/** What the claimant's page shows besides their dispute's state. */
export type AuthorshipView = Readonly<{
  /** The unencoded path parameter shared by the forms. */
  path: { deck: string }
  /** The disputed document's address (F47-AC57); never its title. */
  source: string
  claim: ClaimState
  /** What the last check came to, when the claimant was just sent back. */
  result: CheckResult | null
  /** Seconds until the claimant may check again; 0 when they may now. */
  waitSeconds: number
}>

const postButton = (action: string, label: string, primary: boolean) => (
  <form method="post" action={action}>
    <PageButton variant={primary ? 'default' : 'outline'} type="submit">
      {label}
    </PageButton>
  </form>
)

function checkNotices(view: AuthorshipView, lang: Lang) {
  const t = words[lang]
  if (view.result?.kind === 'refused')
    return (
      <NoticeBlock tone="warning" stack role="alert">
        <p>{t.refused}</p>
        <p>
          {view.result.reason === 'new_author_limit' &&
          view.result.availableAt !== undefined
            ? failureMessage(
                {
                  reason: 'new_author_limit',
                  availableAt: view.result.availableAt,
                },
                lang,
              )
            : registrationWords[lang][view.result.reason]}
        </p>
      </NoticeBlock>
    )
  if (view.result?.kind === 'wait' && view.waitSeconds > 0)
    return (
      <Notice tone="warning" role="alert">
        {t.wait(view.waitSeconds)}
      </Notice>
    )
  if (view.result?.kind !== 'missing') return null
  return (
    <NoticeBlock tone="warning" stack role="alert">
      <p>{t.missing}</p>
      <p>{t.reasons}</p>
      <ul>
        {t.reasonList.map((reason) => (
          <li>{reason}</li>
        ))}
      </ul>
    </NoticeBlock>
  )
}

function codeSection(
  view: AuthorshipView,
  claim: Extract<ClaimState, { code: string }>,
  lang: Lang,
) {
  const t = words[lang]
  const missed = view.result?.kind === 'missing'
  return (
    <>
      <div class="authorship-field">
        <label for="authorship-code">{t.code}</label>
        <CopyField
          __instanceId="CopyField_authorship"
          id="authorship-code"
          value={claim.code}
          label={t.copy}
          copied={t.copied}
        />
        <p>{t.place}</p>
      </div>
      {checkNotices(view, lang)}
      {claim.kind === 'requested' && (
        <NoticeBlock tone="success" stack role="status">
          <p>{t.requested}</p>
          <ul>
            {t.requestedSteps.map((step) => (
              <li>{step}</li>
            ))}
          </ul>
        </NoticeBlock>
      )}
      <div class="block-actions">
        {postButton(
          routeOf('POST /reports/authorship/:deck/check', {
            params: view.path,
          }),
          missed ? t.checkAgain : t.check,
          true,
        )}
        {missed &&
          claim.kind === 'issued' &&
          postButton(
            routeOf('POST /reports/authorship/:deck/request', {
              params: view.path,
            }),
            t.request,
            false,
          )}
      </div>
    </>
  )
}

/**
 * The claimant's dispute page. It names the document's address, which the
 * claimant typed or read on its public page, but never the registration's
 * title, which an unpublished registration keeps to its author.
 */
export function authorshipBody(view: AuthorshipView, lang: Lang) {
  const t = words[lang]
  const { claim } = view
  return (
    <>
      <h1>{t.title}</h1>
      {claim.kind === 'rejected' ? (
        <p>{t.rejected}</p>
      ) : (
        <div class="authorship-flow">
          <p>{t.intro}</p>
          <p class="authorship-source">
            <a href={view.source} rel="noopener noreferrer" target="_blank">
              {view.source}
            </a>
          </p>
          <p>{t.switch}</p>
          <ol class="steps">
            {t.steps.map((step) => (
              <li>{step}</li>
            ))}
          </ol>
          {claim.kind === 'open' ? (
            <div class="block-actions">
              {postButton(
                routeOf('POST /reports/authorship/:deck/code', {
                  params: view.path,
                }),
                t.issue,
                true,
              )}
            </div>
          ) : (
            codeSection(view, claim, lang)
          )}
        </div>
      )}
    </>
  )
}
