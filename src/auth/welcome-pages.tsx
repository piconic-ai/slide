/** @jsxImportSource hono/jsx */
import type { Context } from 'hono'
import { RequestContext } from 'hono/jsx-renderer'
import { SignupConsent } from '@/components/SignupConsent'
import { handleRefusalText, type HandleProblem } from '../handles/refusals'
import { prefixedField } from '../site/prefixed-field'
import { html } from 'hono/html'
import type { Lang } from '../site/i18n'
import { loginText, loginFrame, carried, type Carry } from './login-pages'

export type WelcomeProblem = Readonly<{
  handle?: HandleProblem
  name?: 'empty' | 'too_long'
  /** The box was not ticked. */
  terms?: true
  /** New sign-ups are stopped, so no account is made now. */
  paused?: true
}>

/** The first sign-in's page: the handle and the display name. */
export const welcomePage = (
  context: Context,
  lang: Lang,
  input: Readonly<{
    carry: Carry
    handle?: string
    displayName?: string
    problem?: WelcomeProblem
  }>,
) => {
  const t = loginText[lang]
  const { problem } = input
  const handleError = problem?.handle
    ? handleRefusalText(lang, problem.handle)
    : null
  const nameError = problem?.name
    ? problem.name === 'empty'
      ? t.nameEmpty
      : t.nameTooLong
    : null
  return loginFrame(
    t.welcomeTitle,
    html`${(
      <>
        {' '}
        <h1>{t.welcomeTitle}</h1>
        <p class="field-note">{t.welcomeIntro}</p>
        {problem?.paused ? (
          <>
            <p class="notice-warning" role="alert">
              {t.pausedWelcome}
            </p>
          </>
        ) : (
          ''
        )}
        <form method="post" action="/welcome">
          {carried(input.carry)}
          <div class="field">
            <label for="welcome-handle">{t.handle}</label>
            {prefixedField(
              'slide.community/@',
              html`<input
                id="welcome-handle"
                name="handle"
                autocomplete="off"
                autocapitalize="none"
                spellcheck="false"
                required
                maxlength="39"
                pattern="[a-z0-9][a-z0-9\\-]{0,38}"
                title="${t.handleNote}"
                aria-describedby="welcome-handle-note"
                value="${input.handle ?? ''}"
              />`,
            )}
            {handleError ? (
              <>
                <p class="notice-danger field-error" role="alert">
                  {handleError}
                </p>
              </>
            ) : (
              ''
            )}
            <p class="field-note" id="welcome-handle-note">
              {t.handleNote}
            </p>
          </div>
          <div class="field">
            <label for="welcome-name">{t.displayName}</label>
            <input
              id="welcome-name"
              name="name"
              autocomplete="nickname"
              required
              maxlength={50}
              aria-describedby="welcome-name-note"
              value={input.displayName ?? ''}
            />
            {nameError ? (
              <>
                <p class="notice-danger field-error" role="alert">
                  {nameError}
                </p>
              </>
            ) : (
              ''
            )}
            <p class="field-note" id="welcome-name-note">
              {t.displayNameNote}
            </p>
          </div>
          {
            <RequestContext.Provider value={context}>
              <SignupConsent
                lang={lang}
                terms={t.terms}
                privacy={t.privacy}
                error={problem?.terms ? t.termsRefused : ''}
                submit={t.start}
                note={t.startNote}
              />
            </RequestContext.Provider>
          }
        </form>
        <div class="leave">
          <form method="post" action="/welcome/leave">
            <button class="link-button" type="submit">
              {t.leave}
            </button>
          </form>
          <p class="field-note">{t.leaveNote}</p>
        </div>
      </>
    )}`, // The header would say "sign in" to someone who is signed in, so it
    // shows no account area until they have finished here.
    'none',
  )
}
