import { routeOf } from '@/zero/shared'
import { privatePage } from '../site/private-page-routes'
import type { Context } from 'hono'
import type { Owner } from '../auth/owner-session'
import { langOf } from '../site/lang'
import { checkAuthorization, type AuthorizationRequest } from './authorization'
import {
  consentBody,
  consentFailedTitle,
  consentFailureBody,
  consentPolicy,
  consentTitle,
  type ConsentFailure,
} from './oauth-consent-pages'
import { mcpResource } from './oauth-metadata'
import { readClient, type PreviousGrant } from './oauth-store'

export type C = Context<{ Bindings: Env }>

export type Fields = Readonly<Record<string, string | undefined>>

/** Holds an authorization request while its author signs in. */
export const KEPT_REQUEST_COOKIE = '__Host-slide_authorize'

/** Where sign-in is started so that it lands back on the kept request. */
export const SIGN_IN_FOR_AGENT = routeOf('GET /login', {
  query: { to: 'agent' },
})

export const MAX_CLIENT_ID_LENGTH = 100

export const now = () => Math.floor(Date.now() / 1000)

export const failed = (c: C, failure: ConsentFailure) =>
  privatePage(
    c,
    consentFailedTitle(langOf(c)),
    consentFailureBody(failure, langOf(c)),
    400,
    'narrow',
  )

export async function decide(c: C, fields: Fields) {
  const id = fields.client_id ?? ''
  const client =
    id !== '' && id.length <= MAX_CLIENT_ID_LENGTH
      ? await readClient(c.env.DB, id)
      : null
  return checkAuthorization(fields, client, mcpResource(c.env.PUBLIC_ORIGIN))
}

/** The page that asks the author, with the permissions it lists. */
export function consentPage(
  c: C,
  request: AuthorizationRequest,
  owner: Owner,
  previous: PreviousGrant | null,
) {
  const lang = langOf(c)
  return privatePage(
    c,
    consentTitle(lang),
    consentBody(request, previous, owner.login, lang),
    200,
    'narrow',
    consentPolicy(request.redirectUri),
  )
}
