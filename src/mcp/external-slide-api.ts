import { frameAdvice } from '../external-slides/frame-policy'
import {
  ownershipDisputePath,
  registrationWords,
} from '../external-slides/notice'
import { registerSource } from '../external-slides/registration-api'
import { checkAuthorship } from '../reports/authorship-check-api'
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
        manageUrl: new URL('/my/slides/' + result.slug, env.PUBLIC_ORIGIN).href,
        ...(result.kind === 'created'
          ? { state: 'draft' }
          : { alreadyRegistered: true }),
      })
    case 'claimed': {
      // A claimant who issued a code is checked again on registering (F47-AC53).
      const checked = await checkAuthorship(env, result.id, owner)
      if (checked.kind === 'switched')
        return toolResult({
          slide: checked.slug,
          manageUrl: new URL('/my/slides/' + checked.slug, env.PUBLIC_ORIGIN)
            .href,
          state: 'draft',
          ownershipVerified: true,
        })
      return refusalResult(
        'claimed',
        'Another author has registered this document. To dispute ownership, open ' +
          new URL(ownershipDisputePath(result.id), env.PUBLIC_ORIGIN).href,
      )
    }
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
