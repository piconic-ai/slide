/** @jsxImportSource hono/jsx */
import { PageButton } from '@/components/ui/button/server'
import { SERVICE_NAME } from '../site/service'
import { messages, type Lang } from '../site/i18n'
import { PLAIN_PAGE_POLICY } from '../site/shell'
import {
  consentScopes,
  fieldsOf,
  type AuthorizationRequest,
} from './authorization'
import { isLoopback } from './client-registration'
import { AUTHORIZE_PATH } from './oauth-metadata'
import { scopeText, type Scope } from './scope'
import type { PreviousGrant } from './oauth-store'
import { FrameHelpLink } from '@/components/FrameHelpLink'

/**
 * The form field that says which permissions the page listed. Allowing
 * grants what the page listed, so the answer is read against this: a page
 * opened before a change and answered after it is shown again, not granted
 * what it never listed.
 */
export const SHOWN_SCOPE_FIELD = 'shown_scope'
export const PREVIOUS_GRANT_FIELD = 'previous_grant'

const text = messages({
  ja: {
    title: 'エージェントとの接続',
    heading: 'エージェントとの接続を許可しますか',
    claimedName: 'エージェントが名乗っている名前',
    returnTo: '許可したあとの戻り先',
    can: 'このエージェントは、次のことができます。',
    additional: '今回、追加で許可する操作',
    previous: '許可済みの操作',
    mayPut: 'あなたのスライドを置く、差し替える',
    mayPublish: 'スライドを公開する、公開を止めて下書きに戻す',
    mayExport: '自分のスライド、記事、付箋(自分のメモ)を読み、取り出す',
    mayManageTalks:
      '管理者またはモデレーターを務めるコミュニティの外部スライドを追加し、資料 URL・題名・告知投稿の URL を直し、掲載を外す',
    cannot: 'スライドの削除と記事の公開はできません。',
    compare: `名前は、エージェントが自分で付けたもので、${SERVICE_NAME} は確かめていません。戻り先が、あなたが使っているエージェントのものかを確かめてください。`,
    loopback:
      '戻り先は、このコンピューターで動いているアプリです。自分で始めた接続でなければ、許可しないでください。',
    signedInAs: (login: string) => `@${login} としてログイン中です。`,
    revocable:
      '接続は、設定の「AI エージェントから置く」で、いつでも取り消せます。',
    allow: '許可する',
    deny: '許可しない',
    failedTitle: '接続を始められません',
    failures: {
      missing:
        '接続の要求が見つかりません。エージェントから、もう一度接続を始めてください。',
      invalid_scope: 'このエージェントが求めた権限には対応していません。',
      unknown_client:
        'このエージェントは登録されていません。エージェントから、もう一度接続を始めてください。',
      redirect_uri:
        'エージェントが指定した戻り先が、登録されたものと違います。接続は行いません。',
      invalid_request:
        'エージェントの要求が正しくありません。エージェントから、もう一度接続を始めてください。',
      unsupported_response_type:
        'エージェントの要求が、この接続の方式に合っていません。エージェントから、もう一度接続を始めてください。',
      invalid_target:
        'エージェントが、このサービスではない接続先を指定しています。接続は行いません。',
    },
  },
  en: {
    title: 'Connect an agent',
    heading: 'Allow this agent to connect?',
    claimedName: 'The name the agent gives itself',
    returnTo: 'Where allowing takes you back to',
    can: 'This agent can do the following.',
    additional: 'Additional permissions requested',
    previous: 'Previously allowed',
    mayPut: 'Put up your slides and replace them',
    mayPublish: 'Publish slides and return them to draft',
    mayExport:
      'Read and export your slides, articles and sticky notes (your personal memos)',
    mayManageTalks:
      'Add external slides, edit their URLs, titles and announcement links, and remove them from communities you administer or moderate',
    cannot: 'It cannot delete slides or publish articles.',
    compare: `The agent chose its name itself; ${SERVICE_NAME} has not checked it. Make sure the place it returns to belongs to the agent you are using.`,
    loopback:
      'That is an app running on this computer. If you did not start this connection yourself, do not allow it.',
    signedInAs: (login: string) => `Signed in as @${login}.`,
    revocable:
      'You can end the connection at any time under “Put slides up from an AI agent” in the settings.',
    allow: 'Allow',
    deny: 'Don’t allow',
    failedTitle: 'The connection cannot start',
    failures: {
      missing:
        'There is no connection request. Start the connection again from your agent.',
      invalid_scope: 'This agent did not request a supported permission.',
      unknown_client:
        'This agent is not registered. Start the connection again from your agent.',
      redirect_uri:
        'The agent asked to return somewhere it did not register. Nothing was connected.',
      invalid_request:
        'The agent’s request is not valid. Start the connection again from your agent.',
      unsupported_response_type:
        'The agent asked for a kind of connection this service does not offer. Start the connection again from your agent.',
      invalid_target:
        'The agent named a server other than this service. Nothing was connected.',
    },
  },
})

export type ConsentFailure = keyof (typeof text)['ja']['failures']

export const consentTitle = (lang: Lang) => text[lang].title
export const consentFailedTitle = (lang: Lang) => text[lang].failedTitle

/**
 * The policy of the page that asks. Its form posts to the service, which
 * answers by redirecting to the client; browsers hold that redirect to
 * `form-action` too, so the client's origin is named, and nothing else.
 */
export const consentPolicy = (redirectUri: string) =>
  PLAIN_PAGE_POLICY.replace(
    "form-action 'none'",
    `form-action 'self' ${new URL(redirectUri).origin}`,
  )

/**
 * Asks the author whether an agent may connect. The page says in one
 * sentence what that allows, and names the host the answer goes to, with a
 * warning when that host is this computer, which any local app can claim.
 */
export function consentBody(
  request: AuthorizationRequest,
  previous: PreviousGrant | null,
  login: string,
  lang: Lang,
) {
  const t = text[lang]
  const target = new URL(request.redirectUri)
  const previousScopes = previous?.scopes ?? []
  const labels: Record<Scope, string> = {
    'slides:upload': t.mayPut,
    'slides:export': t.mayExport,
    'slides:publish': t.mayPublish,
    'communities:external-talks': t.mayManageTalks,
  }
  const group = (heading: string, scopes: readonly Scope[]) =>
    scopes.length ? (
      <>
        <p>{heading}</p>
        <ul>
          {scopes.map((scope) => (
            <li>{labels[scope]}</li>
          ))}
        </ul>
      </>
    ) : null
  return (
    <>
      <h1>{t.heading}</h1>
      {group(
        previous ? t.additional : t.can,
        request.scopes.filter((scope) => !previousScopes.includes(scope)),
      )}
      {group(t.previous, previousScopes)}
      <p>{t.cannot}</p>
      <FrameHelpLink place="agent-consent" lang={lang} />
      <p>
        {t.claimedName}
        <br />
        <strong>{request.clientName}</strong>
      </p>
      <p>
        {t.returnTo}
        <br />
        <strong>{target.host}</strong>
      </p>
      <p>{t.compare}</p>
      {isLoopback(target) && <p>{t.loopback}</p>}
      <p class="field-note">
        {t.signedInAs(login)} {t.revocable}
      </p>
      <form method="post" action={AUTHORIZE_PATH}>
        <input
          type="hidden"
          name={SHOWN_SCOPE_FIELD}
          value={scopeText(consentScopes(request, previousScopes))}
        />
        <input
          type="hidden"
          name={PREVIOUS_GRANT_FIELD}
          value={previous?.id ?? ''}
        />
        {Object.entries(fieldsOf(request)).map(([name, value]) => (
          <input type="hidden" name={name} value={value} />
        ))}
        <p class="choice-row">
          <PageButton name="decision" value="allow">
            {t.allow}
          </PageButton>
          <PageButton variant="outline" name="decision" value="deny">
            {t.deny}
          </PageButton>
        </p>
      </form>
    </>
  )
}

export const consentFailureBody = (failure: ConsentFailure, lang: Lang) => (
  <>
    <h1>{text[lang].failedTitle}</h1>
    <p>{text[lang].failures[failure]}</p>
  </>
)
