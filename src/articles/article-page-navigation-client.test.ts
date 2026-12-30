import { afterEach, expect, test, vi } from 'vitest'
import { listenForArticlePages } from './article-page-navigation-client'
import { landOnSlides } from './page-landing-client'

vi.mock('./page-landing-client', () => ({ landOnSlides: vi.fn() }))
afterEach(() => {
  vi.mocked(landOnSlides).mockClear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup(launch = false) {
  vi.useFakeTimers()
  const article = new EventTarget()
  const window = new EventTarget()
  class Link extends EventTarget {
    dataset = { articleJump: '3' }
    closest() {
      return this
    }
  }
  const link = new Link()
  vi.stubGlobal('Element', Link)
  vi.stubGlobal('window', window)
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  const origin = 'https://d-first.content.example'
  const source = { postMessage: vi.fn(), location: { replace: vi.fn() } }
  const frame = {
    src: launch ? '' : origin + '/show',
    dataset: { origin: launch ? origin : undefined },
    contentWindow: source,
    isConnected: true,
    scrollIntoView: vi.fn(),
  }
  const dispose = listenForArticlePages(
    article as HTMLElement,
    frame as unknown as HTMLIFrameElement,
  )
  function click(page: string, extra: Record<string, unknown> = {}) {
    link.dataset.articleJump = page
    const event = Object.assign(new Event('click', { cancelable: true }), {
      button: 0,
      ...extra,
    })
    Object.defineProperty(event, 'target', { value: link })
    article.dispatchEvent(event)
    return event.defaultPrevented
  }
  function reply(id: number, overrides: Record<string, unknown> = {}) {
    window.dispatchEvent(
      Object.assign(new Event('message'), {
        source,
        origin,
        data: { type: 'slide:opened', id },
        ...overrides,
      }),
    )
  }
  return { origin, source, frame, window, dispose, click, reply }
}

test('F03-AC193: only the last reply from the displayed version clears its fallback', () => {
  const e = setup(true)
  for (const invalid of ['', '0', '10000', 'no'])
    expect(e.click(invalid)).toBe(false)
  for (const key of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey'])
    expect(e.click('3', { [key]: true })).toBe(false)
  expect(e.click('3', { button: 1 })).toBe(false)
  expect(landOnSlides).not.toHaveBeenCalled()
  expect(e.click('3')).toBe(true)
  expect(landOnSlides).toHaveBeenCalledExactlyOnceWith(
    expect.anything(),
    e.frame,
    3,
  )
  expect(e.click('5')).toBe(true)
  expect(e.source.postMessage).toHaveBeenLastCalledWith(
    { type: 'slide:open', page: 5, id: 2 },
    e.origin,
  )
  expect(e.frame.scrollIntoView).toHaveBeenCalledWith({
    block: 'start',
    behavior: 'auto',
  })
  e.reply(1)
  e.reply(2, { origin: 'https://other.example' })
  e.reply(2, { source: {} })
  e.reply(2, { data: { type: 'slide:page', id: 2 } })
  vi.advanceTimersByTime(500)
  expect(e.source.location.replace).toHaveBeenCalledExactlyOnceWith(
    e.origin + '/#5',
  )
  e.click('4')
  e.reply(3)
  vi.advanceTimersByTime(500)
  expect(e.source.location.replace).toHaveBeenCalledTimes(1)
  e.dispose()
})

test('F03-AC193: Given pages 3 and 5 pressed within half a second, When the slides answer both, Then both are asked for in order and neither is moved again by the address', () => {
  const e = setup()
  e.click('3')
  e.click('5')
  expect(e.source.postMessage.mock.calls.map(([asked]) => asked)).toEqual([
    { type: 'slide:open', page: 3, id: 1 },
    { type: 'slide:open', page: 5, id: 2 },
  ])
  e.reply(1)
  e.reply(2)
  vi.advanceTimersByTime(5000)
  expect(e.source.location.replace).not.toHaveBeenCalled()
  expect(e.frame.src).toBe(e.origin + '/show')
  e.dispose()
})

test('F03-AC193: pending navigation ends on replacement, pagehide and disposal, including when location.replace is unavailable', () => {
  const e = setup()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  e.click('7')
  expect(e.frame.scrollIntoView).toHaveBeenCalledWith({
    block: 'start',
    behavior: 'smooth',
  })
  e.frame.src = e.origin + '/another'
  vi.advanceTimersByTime(500)
  e.click('7')
  e.frame.isConnected = false
  vi.advanceTimersByTime(500)
  e.frame.isConnected = true
  e.click('7')
  e.window.dispatchEvent(new Event('pagehide'))
  vi.advanceTimersByTime(500)
  expect(e.source.location.replace).not.toHaveBeenCalled()
  e.source.location.replace.mockImplementationOnce(() => {
    throw Error('denied')
  })
  e.click('8')
  vi.advanceTimersByTime(500)
  expect(e.frame.src).toBe(e.origin + '/#8')
  e.click('9')
  e.dispose()
  vi.advanceTimersByTime(500)
  expect(e.source.location.replace).toHaveBeenCalledTimes(1)
  expect(e.click('9')).toBe(false)
})
