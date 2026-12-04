/** Keep the submitter in the native POST and lock a second submission immediately. */
export function guardPublicationSubmit(
  form: HTMLFormElement,
  setDisabled: (value: boolean) => void,
) {
  let pending = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const reset = () => {
    clearTimeout(timer)
    pending = false
    setDisabled(false)
  }
  const submit = (event: SubmitEvent) => {
    if (event.defaultPrevented) return
    if (pending) {
      event.preventDefault()
      return
    }
    pending = true
    // The browser builds the form data after submit listeners finish. Disabling a named
    // submitter earlier would omit the article action from the first POST.
    timer = setTimeout(() => {
      if (event.defaultPrevented) reset()
      else setDisabled(true)
    }, 0)
  }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  form.addEventListener('submit', submit, options)
  window.addEventListener(
    'pageshow',
    (event) => {
      if (event.persisted) reset()
    },
    options,
  )
  window.addEventListener('pagehide', reset, options)
  return () => {
    listeners.abort()
    reset()
  }
}
