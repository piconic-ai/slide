'use client'

import { createSignal } from '@barefootjs/client'
import { registrationWords } from '../src/external-slides/notice'
import { parseSourceUrl } from '../src/external-slides/registration'
import type { Lang } from '../src/site/i18n'

export function ExternalSlideForm(props: { lang: Lang; hidden: boolean }) {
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
    }
  }
  return (
    <form
      action="/my/slides/register-external"
      method="post"
      hidden={props.hidden}
      onSubmit={submit}
    >
      <label>
        {props.lang === 'ja' ? '資料の URL' : 'Document URL'}
        <input name="url" type="url" required onInput={update} />
      </label>
      <button
        className="button-secondary"
        type="submit"
        disabled={!url().trim()}
      >
        {props.lang === 'ja' ? '下書きに登録' : 'Register draft'}
      </button>
      <p role="alert" hidden={!error()}>
        {error()}
      </p>
    </form>
  )
}
