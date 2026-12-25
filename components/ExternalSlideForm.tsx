'use client'

import { Input } from './ui/input'
import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'
import { createSignal } from '@barefootjs/client'
import { registrationWords } from '../src/external-slides/notice'
import { parseSourceUrl } from '../src/external-slides/registration'
import type { Lang } from '../src/site/i18n'

import { signInForSource } from '../src/external-slides/pending-client'

export function ExternalSlideForm(props: {
  lang: Lang
  hidden: boolean
  guest: boolean
  ready: boolean
}) {
  const [url, setUrl] = createSignal('')
  const [error, setError] = createSignal('')
  const update = (event: InputEvent) => {
    setUrl((event.target as HTMLInputElement).value)
    setError('')
  }
  const submit = (event: Event) => {
    const parsed = parseSourceUrl(url())
    if (!parsed.ok) {
      event.preventDefault()
      setError(registrationWords[props.lang][parsed.reason])
      return
    }
    if (props.guest) {
      event.preventDefault()
      try {
        signInForSource(url().trim())
      } catch {
        setError(
          props.lang === 'ja'
            ? 'URL を保持できません。ログイン後に貼り付けてください。'
            : 'Sign in and paste the URL again.',
        )
      }
    }
  }
  return (
    <form
      className="drop-source-form"
      data-source-form=""
      action={routeOf('POST /my/slides/register-external')}
      method="post"
      hidden={props.hidden}
      onSubmit={submit}
    >
      <span className="drop-source-or">
        {props.lang === 'ja' ? 'または' : 'or'}
      </span>
      <label className="drop-source-label">
        {props.lang === 'ja' ? '資料の URL' : 'Document URL'}

        <Input
          name="url"
          type="url"
          placeholder="https://…"
          required
          onInput={update}
        />
      </label>
      <Button
        variant="outline"
        type="submit"
        disabled={!props.ready || !url().trim()}
      >
        {props.guest
          ? props.lang === 'ja'
            ? 'ログインして続ける'
            : 'Sign in to continue'
          : props.lang === 'ja'
            ? '下書きに登録'
            : 'Register draft'}
      </Button>
      {error() && <p role="alert">{error()}</p>}
    </form>
  )
}
