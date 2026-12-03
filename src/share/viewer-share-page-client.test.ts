import { afterEach, expect, test, vi } from 'vitest'
import { watchSharePage } from './viewer-share-page-client'

afterEach(() => vi.unstubAllGlobals())
test('only this frame and version may replace the share link; disposal stops later reports', () => {
  const window = new EventTarget()
  vi.stubGlobal('window', window)
  const source = { postMessage: vi.fn() }
  const frame = {
    dataset: { origin: 'https://private.example', share: '/@owner/talk' },
    contentWindow: source,
  }
  const menu = {
    dataset: { reportedPage: '6' },
    closest: () => ({ querySelector: () => frame }),
  } as unknown as HTMLElement
  const report = vi.fn()
  const off = watchSharePage(menu, 'https://slide.example/@owner/talk', report)
  expect(source.postMessage).toHaveBeenCalledExactlyOnceWith(
    { type: 'slide:page-request' },
    frame.dataset.origin,
  )
  function send(page: unknown, override: Record<string, unknown> = {}) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin: frame.dataset.origin,
        data: { type: 'slide:page', page },
        ...override,
      }),
    )
  }
  expect(report).toHaveBeenCalledExactlyOnceWith(
    'https://slide.example/@owner/talk/6',
  )
  report.mockClear()
  send(2, { source: {} })
  send(2, { origin: 'https://other.example' })
  send(2, { data: { type: 'other', page: 2 } })
  for (const value of [0, 10000, 1.5, '3', null]) send(value)
  expect(report).not.toHaveBeenCalled()
  send(9999)
  send(1)
  off?.()
  send(3)
  expect(report.mock.calls).toEqual([
    ['https://slide.example/@owner/talk/9999'],
    ['https://slide.example/@owner/talk'],
  ])
  expect(
    watchSharePage(
      { closest: () => null } as unknown as HTMLElement,
      'https://slide.example',
      report,
    ),
  ).toBeUndefined()
})
