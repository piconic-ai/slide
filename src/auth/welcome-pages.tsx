/** @jsxImportSource hono/jsx */
import { PageInput } from '@/components/ui/input/server'
import { routeOf } from '@/zero/shared'
import { Notice } from '@/components/Notice'
import { SignupConsent } from '@/components/SignupConsent'
import { handleRefusalText, type HandleProblem } from '../handles/refusals'
import { PrefixedField } from '@/components/PrefixedField'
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
    <>
      {' '}
      <h1>{t.welcomeTitle}</h1>
      <p class="field-note">{t.welcomeIntro}</p>
      {problem?.paused ? (
        <>
          <Notice tone="warning" role="alert">
            {t.pausedWelcome}
          </Notice>
        </>
      ) : (
        ''
      )}
      <form method="post" action={routeOf('POST /welcome')}>
        {carried(input.carry)}
        <div class="field">
          <label for="welcome-handle">{t.handle}</label>
          <PrefixedField prefix="slide.community/@">
            <PageInput
              id="welcome-handle"
              name="handle"
              autocomplete="off"
              autocapitalize="none"
              spellcheck={false}
              required
              maxlength={39}
              pattern={'[a-z0-9][a-z0-9\\-]{0,38}'}
              title={t.handleNote}
              aria-describedby="welcome-handle-note"
              value={input.handle ?? ''}
            />
          </PrefixedField>
          {handleError ? (
            <>
              <Notice tone="danger" fieldError role="alert">
                {handleError}
              </Notice>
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
          <PageInput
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
              <Notice tone="danger" fieldError role="alert">
                {nameError}
              </Notice>
            </>
          ) : (
            ''
          )}
          <p class="field-note" id="welcome-name-note">
            {t.displayNameNote}
          </p>
        </div>
        <SignupConsent
          lang={lang}
          terms={t.terms}
          privacy={t.privacy}
          error={problem?.terms ? t.termsRefused : ''}
          submit={t.start}
          note={t.startNote}
        />
      </form>
      <div class="leave">
        <form method="post" action={routeOf('POST /welcome/leave')}>
          <button class="link-button" type="submit">
            {t.leave}
          </button>
        </form>
        <p class="field-note">{t.leaveNote}</p>
      </div>
    </>, // Keep the account area hidden until registration is complete.
    'none',
  )
}
