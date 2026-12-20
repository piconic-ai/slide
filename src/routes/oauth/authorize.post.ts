import { defineHandler } from '@/zero/server'
import { privatePage } from '../../site/private-page-routes'
import { csrf } from 'hono/csrf'
import { currentOwner } from '../../auth/owner-middleware'
import { accountTitles, signInPrompt } from '../../decks/pages'
import { langOf } from '../../site/lang'
import {
  answerUrl,
  consentScopes,
  CODE_SECONDS,
  hashToken,
  tokenOf,
} from '../../mcp/authorization'
import {
  SHOWN_SCOPE_FIELD,
  PREVIOUS_GRANT_FIELD,
} from '../../mcp/oauth-consent-pages'
import { issuerOf } from '../../mcp/oauth-metadata'
import { insertCode, previousGrant } from '../../mcp/oauth-store'
import { scopeText } from '../../mcp/scope'
import {
  C,
  Fields,
  decide,
  MAX_CLIENT_ID_LENGTH,
  failed,
  now,
  consentPage,
} from '../../mcp/oauth-consent-shared-routes'

const answer = (
  c: C,
  redirectUri: string,
  state: string | null,
  result: Parameters<typeof answerUrl>[1],
) =>
  c.redirect(
    answerUrl(redirectUri, result, state, issuerOf(c.env.PUBLIC_ORIGIN)),
    303,
  )

/** The text fields of a posted form; an uploaded file is not one. */
async function formFields(c: C): Promise<Fields> {
  const body = await c.req.parseBody()
  return Object.fromEntries(
    Object.entries(body).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string',
    ),
  )
}

export default defineHandler(csrf(), async (c) => {
  const fields = await formFields(c)
  // Nothing the page carried is trusted: the request is checked again.
  const decision = await decide(c, fields)
  if (decision.kind === 'untrusted') return failed(c, decision.reason)
  const { request } = decision
  const owner = await currentOwner(c)
  const lang = langOf(c)
  if (!owner)
    return privatePage(
      c,
      accountTitles(lang).signInTitle,
      signInPrompt(lang),
      401,
    )
  if (fields.decision !== 'allow')
    return answer(c, request.redirectUri, request.state, {
      error: 'access_denied',
    })
  // What the author answered is what their page listed. A page opened
  // before the list changed (or one that never said) asks again.
  const previous = await previousGrant(
    c.env.DB,
    request.clientId,
    owner.userId,
    now(),
  )
  const scopes = consentScopes(request, previous?.scopes ?? [])
  if (
    fields[SHOWN_SCOPE_FIELD] !== scopeText(scopes) ||
    (fields[PREVIOUS_GRANT_FIELD] ?? '') !== (previous?.id ?? '')
  )
    return consentPage(c, request, owner, previous)
  const code = tokenOf(crypto.getRandomValues(new Uint8Array(32)))
  await insertCode(c.env.DB, {
    codeHash: await hashToken(code),
    previousGrantId: previous?.id ?? null,
    clientId: request.clientId,
    ownerUserId: owner.userId,
    redirectUri: request.redirectUri,
    codeChallenge: request.codeChallenge,
    scopes,
    expiresAt: now() + CODE_SECONDS,
  })
  return answer(c, request.redirectUri, request.state, { code })
})
