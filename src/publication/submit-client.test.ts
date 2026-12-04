import * as client from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { PublicationSubmit } from '../../components/PublicationSubmit'
import { afterEach, expect, test, vi } from 'vitest'
import { guardPublicationSubmit } from './submit-client'

vi.mock('@barefootjs/client', async (original) => {
  const runtime = await original<typeof client>()
  return { ...runtime, onMount: vi.fn(runtime.onMount) }
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function publication() {
  vi.useFakeTimers()
  const host = new EventTarget()
  vi.stubGlobal('window', host)
  const form = new EventTarget()
  const disabled = vi.fn()
  const dispose = guardPublicationSubmit(form as HTMLFormElement, disabled)
  const submit = () =>
    form.dispatchEvent(new Event('submit', { cancelable: true }))
  return { host, form, disabled, dispose, submit }
}

test('Given a native publication, when it is submitted twice, then only the first submitter contributes its value and returning unlocks the form', () => {
  const view = publication()
  expect(view.submit()).toBe(true)
  expect(view.submit()).toBe(false)
  expect(view.disabled).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(view.disabled).toHaveBeenCalledWith(true)
  view.host.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: false }),
  )
  expect(view.submit()).toBe(false)
  view.host.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  expect(view.disabled).toHaveBeenLastCalledWith(false)
  expect(view.submit()).toBe(true)
  view.host.dispatchEvent(new Event('pagehide'))
  vi.runAllTimers()
  expect(view.disabled).toHaveBeenLastCalledWith(false)
  view.dispose()
})

test('Given an interrupted submission or a disposed form, when another action runs, then it never inherits a pending timer', () => {
  const view = publication()
  const prevented = new Event('submit', { cancelable: true })
  prevented.preventDefault()
  view.form.dispatchEvent(prevented)
  view.form.addEventListener('submit', (event) => event.preventDefault(), {
    once: true,
  })
  expect(view.submit()).toBe(false)
  vi.runAllTimers()
  expect(view.disabled).toHaveBeenLastCalledWith(false)
  expect(view.submit()).toBe(true)
  view.dispose()
  view.disabled.mockClear()
  vi.runAllTimers()
  expect(view.submit()).toBe(true)
  expect(view.submit()).toBe(true)
  expect(view.disabled).not.toHaveBeenCalled()
})

test.each([undefined, 'publish', 'unpublish'] as const)(
  'the %s publication button keeps its original submitter and guards only its own form until disposal',
  (action) => {
    vi.useFakeTimers()
    const window = new EventTarget()
    vi.stubGlobal('window', window)
    let mounted: (() => void) | undefined
    vi.mocked(client.onMount).mockImplementationOnce((callback) => {
      mounted = callback
    })
    const actual = new EventTarget()
    const other = new EventTarget()
    const submit = (form: EventTarget) =>
      form.dispatchEvent(new Event('submit', { cancelable: true }))
    const { tree, dispose } = client.createRoot((dispose) => ({
      tree: PublicationSubmit({
        label: 'Submit',
        className: 'button-primary',
        ...(action ? { articleAction: action } : {}),
      }),
      dispose,
    }))
    if (!isValidElement(tree) || !mounted)
      throw new Error('Missing publication button')
    expect(tree.props.type).toBe('submit')
    expect(tree.props.name).toBe(action ? 'action' : undefined)
    expect(tree.props.value).toBe(action)
    tree.props.ref({ form: actual })
    mounted()
    expect([submit(actual), submit(actual)]).toEqual([true, false])
    expect([submit(other), submit(other)]).toEqual([true, true])
    dispose()
    expect([submit(actual), submit(actual)]).toEqual([true, true])
    expect(vi.getTimerCount()).toBe(0)
  },
)
