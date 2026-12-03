import { HttpError } from '@barefootjs/client'
import { editorText } from './editor-text'
import type { Lang } from '../site/i18n'

type SaveResult = { revision: number; pending: boolean; savedAt: number }
type Bindings = {
  lang: Lang
  initial: () => string | null
  stale: boolean
  body: () => string
  write: () => Promise<unknown>
  accept: (result: SaveResult) => void
  say: (text: string) => void
}

function savedResult(value: unknown): value is SaveResult {
  return (
    typeof value === 'object' &&
    value !== null &&
    'revision' in value &&
    Number.isSafeInteger(value.revision) &&
    'pending' in value &&
    typeof value.pending === 'boolean' &&
    'savedAt' in value &&
    typeof value.savedAt === 'number' &&
    Number.isFinite(value.savedAt)
  )
}

/** A manual submit waits for this editor's writes in revision order. */
export function editorSave(bindings: Bindings) {
  const words = editorText[bindings.lang]
  let saved: string | null = null
  let mode: 'writing' | 'stopped' | 'too-long' = bindings.stale
    ? 'stopped'
    : 'writing'
  let timer: ReturnType<typeof setTimeout> | undefined
  let flight: Promise<void> | undefined
  let disposed = false
  let submitting = false
  let resubmit = false

  function cancel() {
    clearTimeout(timer)
    timer = undefined
  }
  function schedule(ms: number) {
    cancel()
    if (!disposed && mode === 'writing') timer = setTimeout(save, ms)
  }
  function failed(error: unknown, sent: string) {
    if (error instanceof HttpError) {
      const terminal: Record<number, string> = {
        401: words.signedOut,
        404: words.gone,
        409: words.conflict,
        400: words.invalid,
      }
      if (
        error.status === 400 &&
        typeof error.body === 'object' &&
        error.body &&
        'error' in error.body &&
        error.body.error === 'too_long'
      ) {
        if (bindings.body() === sent) {
          mode = 'too-long'
          bindings.say(words.tooLongLive)
        }
        return
      }
      if (terminal[error.status]) {
        mode = 'stopped'
        cancel()
        bindings.say(terminal[error.status])
        return
      }
    }
    bindings.say(words.failed)
    schedule(5000)
  }
  async function send(sent: string) {
    try {
      const result = await bindings.write()
      if (disposed) return
      if (!savedResult(result)) throw new Error('Invalid article save response')
      saved = sent
      bindings.accept(result)
      if (bindings.body() === sent) {
        const time = new Date(result.savedAt * 1000).toLocaleTimeString(
          bindings.lang === 'ja' ? 'ja-JP' : 'en-US',
          { hour: '2-digit', minute: '2-digit' },
        )
        bindings.say(words.savedAt.replace('{time}', time))
      }
    } catch (error) {
      if (!disposed) failed(error, sent)
    } finally {
      flight = undefined
      if (!disposed && !timer && bindings.body() !== saved) schedule(1500)
    }
  }
  function save() {
    cancel()
    if (disposed || mode !== 'writing' || flight || bindings.body() === saved)
      return flight
    bindings.say(words.saving)
    flight = send(bindings.body())
    return flight
  }
  async function settle() {
    for (let turn = 0; turn < 8; turn++) {
      cancel()
      if (flight) {
        await flight
        continue
      }
      if (disposed || mode !== 'writing' || bindings.body() === saved) return
      const before = saved
      await save()
      if (before === saved) return
    }
  }
  function submit(event: SubmitEvent) {
    if (resubmit) return
    if (submitting) {
      event.preventDefault()
      return
    }
    submitting = true
    if (!flight && !timer && bindings.body() === saved) return
    event.preventDefault()
    const form = event.target
    const submitter = event.submitter
    if (!(form instanceof HTMLFormElement)) return
    void settle().then(() => {
      // The browser ignores requestSubmit while the original submit is dispatching.
      setTimeout(() => {
        if (disposed || !form.isConnected) return
        resubmit = true
        form.requestSubmit(submitter)
      }, 0)
    })
  }
  return {
    start() {
      saved = bindings.initial()
      if (mode === 'stopped') bindings.say(words.conflict)
      else if (bindings.body() !== saved) schedule(1500)
    },
    changed() {
      if (mode === 'too-long') {
        mode = 'writing'
        bindings.say('')
      }
      schedule(1500)
    },
    submit,
    warn(event: BeforeUnloadEvent) {
      if (submitting || bindings.body() === saved) return
      event.preventDefault()
      event.returnValue = ''
    },
    dispose() {
      disposed = true
      cancel()
    },
  }
}
