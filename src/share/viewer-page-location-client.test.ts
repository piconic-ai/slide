import { afterEach, expect, test, vi } from 'vitest'
import { trackViewerPage } from './viewer-page-location-client'

afterEach(() => vi.unstubAllGlobals())

function view(earlyPage?: string, earlyTotal?: string) {
  const window = new EventTarget()
  const origin = 'https://version.example'
  const share = '/@owner/talk'
  const location = {
    pathname: share,
    href: 'https://slide.example' + share + '?lang=en',
    search: '?lang=en',
  }
  const history = { state: { key: 'current' }, replaceState: vi.fn() }
  vi.stubGlobal('window', window)
  vi.stubGlobal('location', location)
  vi.stubGlobal('history', history)
  const frame = {
    dataset: { share, earlyPage, earlyTotal },
    src: origin + '/',
    isConnected: true,
    contentWindow: { postMessage: vi.fn() },
  }
  const link = {
    dataset: {},
    href: 'https://slide.example/reports/new?slide=old',
    hasAttribute: () => false,
  }
  const muted = {
    dataset: { muted: 'true', muteHref: '/mutes/new?handle=owner&slide=old' },
    href: '/settings',
    hasAttribute: (name: string) => name === 'data-mute-href',
  }
  const languageLink = { hreflang: 'ja', href: '' }
  const viewer = Object.assign(new EventTarget(), {
    ownerDocument: { querySelectorAll: () => [languageLink] },
    dataset: { currentSlide: '' } as DOMStringMap,
    querySelectorAll: () => [link, muted],
  })
  const stop = trackViewerPage(
    viewer as unknown as HTMLElement,
    frame as unknown as HTMLIFrameElement,
  )
  const report = (page: unknown, overrides = {}) =>
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        origin,
        source: frame.contentWindow,
        data: { type: 'slide:page', page },
        ...overrides,
      }),
    )
  return {
    window,
    viewer,
    frame,
    history,
    muted,
    link,
    stop,
    report,
    share,
    languageLink,
  }
}

test('Given an early page, current sharing, query and ordinary return links agree without leaving the muted settings link', () => {
  const v = view('4')
  expect(v.frame.dataset.earlyPage).toBeUndefined()
  expect(v.viewer.dataset.currentSlide).toBe(v.share + '/4')
  expect(v.history.replaceState).toHaveBeenCalledWith(
    v.history.state,
    '',
    v.share + '/4?lang=en',
  )
  expect(
    new URL(v.link.href, 'https://slide.example').searchParams.get('slide'),
  ).toBe(v.share + '/4')
  expect(
    new URL(v.muted.dataset.muteHref, 'https://slide.example').searchParams.get(
      'slide',
    ),
  ).toBe(v.share + '/4')
  expect(v.languageLink.href).toBe(v.share + '/4?lang=ja')
  expect(v.muted.href).toBe('/settings')
  expect(v.frame.contentWindow.postMessage).toHaveBeenCalledOnce()
  v.report(4)
  expect(v.history.replaceState).toHaveBeenCalledOnce()
  v.report(1)
  expect(v.viewer.dataset.currentSlide).toBe(v.share)
})

test('Given old or invalid reports, only a valid page of the current frame can change history', () => {
  const v = view('ignored')
  for (const page of [0, -1, 1.5, '3', 10000, null]) v.report(page)
  v.report(3, { source: {} })
  v.report(3, { origin: 'https://another-version.example' })
  v.report(3, { data: { type: 'other', page: 3 } })
  v.window.dispatchEvent(new Event('pagehide'))
  v.report(3)
  expect(v.history.replaceState).not.toHaveBeenCalled()
  v.window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  expect(v.frame.contentWindow.postMessage).toHaveBeenCalledTimes(2)
  v.history.replaceState.mockImplementationOnce(() => {
    throw new Error('rate limited')
  })
  v.report(9999)
  expect(v.viewer.dataset.currentSlide).toBe(v.share + '/9999')
  v.frame.src = 'https://another-version.example/'
  v.report(7)
  v.frame.src = 'https://version.example/'
  v.frame.isConnected = false
  v.report(5)
  v.stop?.()
  v.frame.isConnected = true
  v.report(6)
  expect(v.history.replaceState).toHaveBeenCalledTimes(1)
})

test('Given a frame without a share address, it installs no reporting session', () => {
  expect(
    trackViewerPage({} as HTMLElement, { dataset: {} } as HTMLIFrameElement),
  ).toBeUndefined()
})

test('Given an early total, When only the total changes, Then listeners see both values together', () => {
  const v = view('3', '3')
  expect(v.frame.dataset.earlyTotal).toBeUndefined()
  expect(v.viewer.dataset.slideTotal).toBe('3')
  const state = vi.fn(() => [
    v.viewer.dataset.currentSlide,
    v.viewer.dataset.slideTotal,
  ])
  v.viewer.addEventListener('viewer-page-changed', state)
  for (const total of [5, 5, 2, 0, '3', 3.5, 10000, undefined, 9999]) {
    v.report(3, { data: { type: 'slide:page', page: 3, total } })
  }
  expect(state.mock.results.map((result) => result.value)).toEqual([
    [v.share + '/3', '5'],
    [v.share + '/3', undefined],
    [v.share + '/3', '9999'],
  ])
  expect(v.history.replaceState).toHaveBeenCalledOnce()
})
