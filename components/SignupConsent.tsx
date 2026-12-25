'use client'

import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'
import { Notice } from './Notice'

import { createSignal, onMount } from '@barefootjs/client'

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
  let checkbox: HTMLInputElement
  onMount(() => {
    setAgreed(checkbox.checked)
    setReady(true)
  })
  return (
    <div className="signup-consent">
      <div className="field">
        <label className="agree" for="welcome-terms">
          <input
            id="welcome-terms"
            name="terms"
            type="checkbox"
            value="on"
            data-terms=""
            ref={(input: HTMLInputElement) => {
              checkbox = input
            }}
            onChange={() => setAgreed(checkbox.checked)}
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
