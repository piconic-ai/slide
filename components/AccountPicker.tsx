'use client'

import {
  FACE_SHOWN,
  faceSizes,
  faceSrcset,
  faceSrcsetOf,
} from '../src/profile/face-size'
import {
  createMemo,
  createQuery,
  createSignal,
  http,
  onCleanup,
} from '@barefootjs/client'
import { initialOf } from '../src/follows/people'
import {
  pickerText,
  readPickerAccounts,
  type PickerAccount,
} from '../src/site/account-picker-shape'
import type { Lang } from '../src/site/i18n'

interface AccountPickerProps {
  id: string
  searchPath: string
  label: string
  submitLabel: string
  lang: Lang
}

type PickerState =
  | { kind: 'idle' | 'empty' | 'failed' }
  | { kind: 'matches'; accounts: PickerAccount[] }
  | { kind: 'chosen'; account: PickerAccount }

/** Search by handle and submit only the account the user explicitly confirms. */
export function AccountPicker(props: AccountPickerProps) {
  const [state, setState] = createSignal<PickerState>({ kind: 'idle' })
  const [active, setActive] = createSignal(0)
  const matches = createMemo(() => {
    const current = state()
    return current.kind === 'matches' ? current.accounts : []
  })
  const chosen = createMemo(() => {
    const current = state()
    return current.kind === 'chosen' ? current.account : null
  })
  const t = pickerText[props.lang]
  const optionId = (account: PickerAccount) =>
    props.id + '-options-' + account.handle
  let field: HTMLInputElement
  let timer: ReturnType<typeof setTimeout> | undefined
  let lookup: AbortController | undefined

  let searchHandle = ''
  let searchId = ''
  const [, loadAccounts] = createQuery(
    () =>
      http.get<unknown>(props.searchPath, {
        q: searchHandle,
        request: searchId,
      }),
    { initial: [] },
  )

  const cancel = () => {
    clearTimeout(timer)
    lookup?.abort()
  }
  onCleanup(() => cancel())

  const close = () => {
    cancel()
    if (state().kind === 'matches') setState({ kind: 'idle' })
  }

  const find = async (handle: string, signal: AbortSignal) => {
    try {
      searchHandle = handle
      searchId = crypto.randomUUID()
      const accounts = readPickerAccounts(await loadAccounts())
      if (signal.aborted) return
      setActive(0)
      setState(
        accounts.length ? { kind: 'matches', accounts } : { kind: 'empty' },
      )
    } catch {
      if (!signal.aborted) setState({ kind: 'failed' })
    }
  }

  const search = (input: HTMLInputElement, composing: boolean) => {
    cancel()
    setState({ kind: 'idle' })
    const handle = input.value.trim()
    if (!handle || handle === '@' || composing) return
    const controller = new AbortController()
    lookup = controller
    timer = setTimeout(() => void find(handle, controller.signal), 300)
  }

  const choose = (person: PickerAccount) => {
    cancel()
    setState({ kind: 'chosen', account: person })
    field.value = '@' + person.handle
  }

  const navigate = (event: KeyboardEvent) => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Escape') return close()
    if (event.key === 'Enter') {
      event.preventDefault()
      const account = matches()[active()]
      if (account) choose(account)
      return
    }
    const direction =
      event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (!direction || !matches().length) return
    event.preventDefault()
    const index = Math.max(
      0,
      Math.min(matches().length - 1, active() + direction),
    )
    setActive(index)
    document
      .getElementById(optionId(matches()[index]))
      ?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div className="account-picker">
      <label for={props.id}>{props.label}</label>
      <input
        id={props.id}
        type="text"
        role="combobox"
        aria-expanded={matches().length ? 'true' : 'false'}
        aria-autocomplete="list"
        aria-controls={props.id + '-options'}
        aria-activedescendant={
          matches()[active()] ? optionId(matches()[active()]) : undefined
        }
        autocomplete="off"
        {...{ autocapitalize: 'none' }}
        spellcheck={false}
        maxlength={40}
        placeholder="@handle"
        required
        ref={(input: HTMLInputElement) => {
          field = input
          // The server-rendered field can already contain text when this module arrives.
          if (input.value) search(input, false)
        }}
        onInput={(event: InputEvent) =>
          search(event.currentTarget as HTMLInputElement, event.isComposing)
        }
        onCompositionStart={(event: CompositionEvent) =>
          search(event.currentTarget as HTMLInputElement, true)
        }
        onCompositionEnd={(event: CompositionEvent) =>
          search(event.currentTarget as HTMLInputElement, false)
        }
        onFocus={(event: FocusEvent) => {
          if (!chosen()) search(event.currentTarget as HTMLInputElement, false)
        }}
        onBlur={() => close()}
        onKeyDown={navigate}
      />
      <div
        id={props.id + '-options'}
        role="listbox"
        aria-label={t.options}
        hidden={!matches().length}
      >
        {matches().map((person, index) => (
          <div
            key={person.userId}
            role="option"
            id={optionId(person)}
            aria-selected={index === active() ? 'true' : 'false'}
            onMouseDown={(event: MouseEvent) => event.preventDefault()}
            onClick={() => choose(person)}
          >
            <span className="person-face" aria-hidden="true">
              {initialOf(person.name || person.handle)}
              {person.avatarUrl ? (
                <img
                  data-cover
                  src={person.avatarUrl}
                  srcset={faceSrcset(person.avatarUrl)}
                  sizes={faceSizes(FACE_SHOWN.list)}
                  alt=""
                />
              ) : null}
            </span>
            <span className="person-names">
              <strong>{person.name || '@' + person.handle}</strong>
              {person.name ? (
                <span className="person-handle">{'@' + person.handle}</span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
      <div role="status">
        {state().kind === 'empty'
          ? t.empty
          : state().kind === 'failed'
            ? t.failed
            : ''}
        {chosen() ? (
          <div className="account-card">
            <span className="person-face" aria-hidden="true">
              {initialOf(chosen()?.name || chosen()?.handle || '')}
              {chosen()?.avatarUrl ? (
                <img
                  data-cover
                  src={chosen()?.avatarUrl ?? undefined}
                  srcset={faceSrcsetOf(chosen()?.avatarUrl)}
                  sizes={faceSizes(FACE_SHOWN.list)}
                  alt=""
                />
              ) : null}
            </span>
            <span className="person-names">
              <strong>{chosen()?.name || '@' + chosen()?.handle}</strong>
              {chosen()?.name ? (
                <span className="person-handle">{'@' + chosen()?.handle}</span>
              ) : null}
            </span>
            <a
              href={'/@' + chosen()?.handle}
              target="_blank"
              rel="noopener"
              aria-label={t.newTab}
            >
              {t.profile}
            </a>
          </div>
        ) : null}
      </div>
      <input type="hidden" name="userId" value={chosen()?.userId ?? ''} />
      <input type="hidden" name="handle" value={chosen()?.handle ?? ''} />
      <button type="submit" className="button-primary" disabled={!chosen()}>
        {props.submitLabel}
      </button>
    </div>
  )
}
