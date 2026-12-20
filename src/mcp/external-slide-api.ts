import { routeOf } from '@/zero/shared'
import { frameAdvice } from '../external-slides/frame-policy'
import {
  ownershipDisputePath,
  registrationWords,
} from '../external-slides/notice'
import { registerSource } from '../external-slides/registration-api'
import { checkOutcomePath } from '../reports/authorship-paths'
import {
  checkAuthorship,
  type CheckOutcome,
} from '../reports/authorship-check-api'
import { newAuthorMessage } from './refusal'
import { refusalResult, toolResult } from './tools'

const refusal = {
  url_not_public: registrationWords.en.url_not_public,
  url_invalid: 'Enter a complete document URL.',
  url_credentials: 'Remove the username and password from the document URL.',
  url_scheme: 'Use an HTTP or HTTPS URL for the document.',
  url_too_long: 'The document URL is too long.',
  daily_starts_exceeded:
    'This account has reached its daily limit on upload starts.',
} as const

const iso = (seconds: number) =>
  new Date(seconds * 1000).toISOString().replace('.000Z', 'Z')

/** What a registration of someone else's document came to, after the check. */
function claimedResult(env: Env, deckId: string, checked: CheckOutcome) {
  const dispute = new URL(ownershipDisputePath(deckId), env.PUBLIC_ORIGIN).href
  switch (checked.kind) {
    case 'switched':
      return toolResult({
        slide: checked.slug,
        manageUrl: new URL(
          routeOf('GET /my/slides/:deck', { params: { deck: checked.slug } }),
          env.PUBLIC_ORIGIN,
        ).href,
        state: 'draft',
        ownershipVerified: true,
      })
    case 'missing':
      // The page offers the operator request only with the miss in its address.
      return refusalResult(
        'verification_code_not_found',
        'Another author has registered this document, and your verification code was not found in the description of its page (og:description, description or twitter:description). Add the code to the description, wait for the change to reach the page and save again, or ask the operator to check at ' +
          new URL(checkOutcomePath(deckId, checked), env.PUBLIC_ORIGIN).href,
      )
    case 'wait':
      return refusalResult(
        'verification_check_too_soon',
        `Another author has registered this document. Its page was checked for your verification code less than a minute ago; save again from ${iso(checked.availableAt)} (UTC).`,
      )
    case 'refused':
      return refusalResult(
        'verification_registration_refused',
        'Your verification code was found, but this account cannot register the document now, so the registration was not switched and the current one stays. ' +
          (checked.registration.kind === 'new_author_limit'
            ? newAuthorMessage(
                'This new account has reached its daily limit on new slides',
                checked.registration.availableAt,
              )
            : checked.registration.kind === 'daily_starts_exceeded'
              ? refusal.daily_starts_exceeded
              : refusal[checked.registration.kind]),
      )
    case 'unavailable':
      return refusalResult(
        'claimed',
        'Another author has registered this document. To dispute ownership, open ' +
          dispute,
      )
  }
}

export async function saveExternalSlide(env: Env, owner: string, url: string) {
  const result = await registerSource(env, owner, url)
  switch (result.kind) {
    case 'created':
    case 'existing':
      return toolResult({
        slide: result.slug,
        ...(result.kind === 'created' && result.frameRefusal
          ? {
              warning: frameAdvice(
                result.frameRefusal,
                env.PUBLIC_ORIGIN,
                'en',
              ),
            }
          : {}),
        manageUrl: new URL(
          routeOf('GET /my/slides/:deck', { params: { deck: result.slug } }),
          env.PUBLIC_ORIGIN,
        ).href,
        ...(result.kind === 'created'
          ? { state: 'draft' }
          : { alreadyRegistered: true }),
      })
    case 'claimed':
      return claimedResult(
        env,
        result.id,
        // A claimant who issued a code is checked again on registering (F47-AC58).
        await checkAuthorship(env, result.id, owner),
      )
    case 'new_author_limit':
      return refusalResult(
        'new_author_limit',
        newAuthorMessage(
          'This new account has reached its daily limit on new slides',
          result.availableAt,
        ),
      )
    default:
      return refusalResult(result.kind, refusal[result.kind])
  }
}
