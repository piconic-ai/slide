'use client'

import { Input } from './ui/input'
import { Button } from './ui/button'
import { routeOf } from '@/zero/shared'
import { createSignal } from '@barefootjs/client'
import type { StashPlace } from '../src/drops/stash'
import { registrationWords } from '../src/external-slides/notice'
import { parseSourceUrl } from '../src/external-slides/registration'
import type { Lang } from '../src/site/i18n'
import { signInForSource } from '../src/external-slides/pending-client'

const words = {
  ja: {
    label: 'ほかのサイトのスライドは URL で',
    register: '登録',
    notKept: 'URL を保持できません。ログイン後に貼り付けてください。',
  },
  en: {
    label: 'Slides on another site, by URL',
    register: 'Add',
    notKept: 'Sign in and paste the URL again.',
  },
} satisfies Record<Lang, unknown>

export function ExternalSlideForm(props: {
  lang: Lang
  /** Where a guest signs in to and comes back from; none for a member. */
  signIn: StashPlace | null
  ready: boolean
}) {
  const t = words[props.lang]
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
    if (props.signIn) {
      event.preventDefault()
      try {
        signInForSource(url().trim(), props.signIn)
      } catch {
        setError(t.notKept)
      }
    }
  }
  return (
    <form
      className="drop-source-form"
      data-source-form=""
      action={routeOf('POST /my/slides/register-external')}
      method="post"
      onSubmit={submit}
    >
      <label for="drop-source-url">{t.label}</label>
      <Input
        id="drop-source-url"
        name="url"
        type="url"
        placeholder="https://"
        required
        onInput={update}
      />
      <Button
        variant="outline"
        type="submit"
        disabled={!props.ready || !url().trim()}
      >
        {t.register}
      </Button>
      {error() && <p role="alert">{error()}</p>}
    </form>
  )
}
