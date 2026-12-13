import * as client from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { OwnerPreview } from '../../components/OwnerPreview'
import { afterEach, expect, test, vi } from 'vitest'
import { mountOwnerPreview } from './owner-preview-client'

vi.mock('@barefootjs/client', async (original) => {
  const runtime = await original<typeof client>()
  return { ...runtime, onMount: vi.fn(runtime.onMount) }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function preview() {
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
  })
  const reload = vi.fn()
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', document)
  vi.stubGlobal('location', { reload })
  const origin = 'https://version.example'
  const viewer = { dataset: { currentSlide: '/@owner/talk/15' } }
  const frame = {
    closest: () => viewer,
    isConnected: true,
    contentWindow: {},
    name: 'deck-frame',
    dataset: { origin },
  }
  const tokenInput = { value: 'original' }
  const form = {
    action: '',
    querySelector: () => tokenInput,
    isConnected: true,
    target: frame.name,
    submit: vi.fn(),
    closest: () => ({ querySelector: () => frame }),
  }
  const notice = {
    isConnected: true,
    closest: () => ({ querySelector: () => form }),
  }
  const show = vi.fn()
  const mount = () => mountOwnerPreview(notice as unknown as HTMLElement, show)
  const message = (changes = {}) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data: { type: 'slide:preview-unavailable' },
        ...changes,
      }),
    )
  return {
    window,
    document,
    reload,
    frame,
    form,
    notice,
    show,
    mount,
    message,
    tokenInput,
  }
}

test('Given the same form mounts twice, it submits once and only its active matching frame may update the notice', () => {
  const view = preview()
  const first = view.mount()
  first?.()
  view.message()
  expect(view.show).not.toHaveBeenCalled()
  view.mount()
  expect(view.form.submit).toHaveBeenCalledTimes(1)
  view.message({ source: {} })
  view.message({ origin: 'https://another-version.example' })
  view.message({ data: { type: 'slide:page' } })
  expect(view.show).not.toHaveBeenCalled()
  view.message()
  view.message({
    data: { type: 'slide:preview-unavailable', reason: 'expired' },
  })
  expect(view.show.mock.calls).toEqual([['unsupported'], ['expired']])
  view.window.dispatchEvent(new Event('pagehide'))
  view.message()
  view.window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: false }),
  )
  view.frame.isConnected = false
  view.message()
  expect(view.show).toHaveBeenCalledTimes(2)
})

test('Given a previously launched form, it reloads once on a visible return after four minutes, including across a remount', () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(5000)
  const view = preview()
  view.mount()?.()
  clock.mockReturnValue(245000)
  view.mount()
  view.document.dispatchEvent(new Event('visibilitychange'))
  expect(view.reload).not.toHaveBeenCalled()
  clock.mockReturnValue(305001)
  view.message()
  expect(view.show).toHaveBeenCalledWith('expired')
  view.document.visibilityState = 'hidden'
  view.document.dispatchEvent(new Event('visibilitychange'))
  expect(view.reload).not.toHaveBeenCalled()
  view.document.visibilityState = 'visible'
  view.window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  view.document.dispatchEvent(new Event('visibilitychange'))
  expect(view.reload).toHaveBeenCalledTimes(1)
})

test('Given a form that does not target its own frame, it never starts the preview', () => {
  const view = preview()
  view.form.target = 'other-frame'
  expect(view.mount()).toBeUndefined()
  expect(view.form.submit).not.toHaveBeenCalled()
})

test('disposing the owner notice releases its navigation listeners without submitting the one-time form again', () => {
  const view = preview()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
  let afterRef: (() => void) | undefined
  vi.mocked(client.onMount).mockImplementationOnce((mount) => {
    afterRef = mount
  })
  const { tree, dispose } = client.createRoot((dispose) => ({
    tree: OwnerPreview({
      expired: 'Preview expired',
      unsupported: 'Preview unsupported',
    }),
    dispose,
  }))
  if (!isValidElement(tree) || !afterRef)
    throw new Error('Missing owner preview')
  tree.props.ref(view.notice)
  afterRef()
  expect(view.form.submit).toHaveBeenCalledOnce()
  const restore = () =>
    view.window.dispatchEvent(
      Object.assign(new Event('pageshow'), { persisted: true }),
    )
  clock.mockReturnValue(250000)
  dispose()
  restore()
  expect(view.reload).not.toHaveBeenCalled()
  expect(view.form.submit).toHaveBeenCalledOnce()
})

test('F26-AC113: Returning just after four minutes renews the frame once and keeps the article document', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
  const fetch = vi.fn(async () => Response.json({ token: 'fresh' }))
  vi.stubGlobal('fetch', fetch)
  const view = preview()
  const renew = {
    mintPath: '/api/slides/talk/preview-launch',
    deploymentId: 'version',
    action: 'https://version.example/_preview/launch?lang=ja',
  }
  mountOwnerPreview(view.notice as unknown as HTMLElement, view.show, renew)
  const resume = () =>
    view.document.dispatchEvent(new Event('visibilitychange'))
  clock.mockReturnValue(241000)
  resume()
  expect(fetch).not.toHaveBeenCalled()
  clock.mockReturnValue(241001)
  resume()
  resume()
  await expect.poll(() => view.form.submit.mock.calls.length).toBe(2)
  resume()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledWith(
    renew.mintPath,
    expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ deploymentId: 'version' }),
    }),
  )
  expect(view.form.action).toBe(renew.action + '&page=15')
  expect(view.tokenInput.value).toBe('fresh')
  expect(view.reload).not.toHaveBeenCalled()
})

test('F26-AC113: A failed renewal shows the expiry notice and retries on the next return', async () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(0)
  const fetch = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ token: 'retry' }))
  vi.stubGlobal('fetch', fetch)
  const view = preview()
  mountOwnerPreview(view.notice as unknown as HTMLElement, view.show, {
    mintPath: '/api/slides/talk/preview-launch',
    deploymentId: 'version',
    action: 'https://version.example/_preview/launch',
  })
  const resume = () =>
    view.document.dispatchEvent(new Event('visibilitychange'))
  clock.mockReturnValue(300000)
  resume()
  await expect.poll(() => view.show.mock.calls).toEqual([['expired']])
  expect(view.form.submit).toHaveBeenCalledOnce()
  resume()
  await expect.poll(() => view.form.submit.mock.calls.length).toBe(2)
  expect(view.tokenInput.value).toBe('retry')
  expect(view.show).toHaveBeenLastCalledWith(null)
  expect(view.reload).not.toHaveBeenCalled()
})
