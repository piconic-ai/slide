'use client'

import { Checkbox } from './ui/checkbox'
import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'
import { Notice } from './Notice'

import { createSignal } from '@barefootjs/client'

interface ConsentProps {
  lang: 'ja' | 'en'
  terms: string
  privacy: string
  error: string
  submit: string
  note: string
}

export function SignupConsent(props: ConsentProps) {
  const [ready, setReady] = createSignal(false)
  const [agreed, setAgreed] = createSignal(false)
  return (
    <div className="signup-consent">
      <div className="field">
        <label className="choice" for="welcome-terms">
          <Checkbox
            id="welcome-terms"
            name="terms"
            value="on"
            data-terms=""
            // It may have been pressed before this script came.
            ref={(input: HTMLInputElement) => {
              setAgreed(input.checked)
              setReady(true)
            }}
            onChange={(event: Event) =>
              setAgreed((event.currentTarget as HTMLInputElement).checked)
            }
          />
          <span>
            {props.lang === 'en' ? 'I agree to the ' : ''}
            <a className="terms-link" href={routeOf('GET /terms')}>
              {props.terms}
            </a>
            {props.lang === 'en' ? ' and the ' : 'と'}
            <a className="terms-link" href={routeOf('GET /privacy')}>
              {props.privacy}
            </a>
            {props.lang === 'en' ? '.' : 'に同意します。'}
          </span>
        </label>
        {props.error && (
          <Notice tone="danger" role="alert" fieldError>
            {props.error}
          </Notice>
        )}
      </div>
      <Button
        type="submit"
        data-start=""
        aria-describedby="welcome-start-note"
        disabled={ready() && !agreed()}
      >
        {props.submit}
      </Button>
      <p
        className="field-note"
        id="welcome-start-note"
        hidden={!ready() || agreed()}
      >
        {props.note}
      </p>
    </div>
  )
}
