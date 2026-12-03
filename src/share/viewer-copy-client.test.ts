import { afterEach, expect, test, vi } from 'vitest'
import { viewerClipboard } from './viewer-copy-client'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function setup() {
  vi.useFakeTimers()
  const writeText = vi.fn<(value: string) => Promise<void>>()
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const mark = vi.fn()
  const announce = vi.fn()
  const clipboard = viewerClipboard(mark, announce)
  const field = (value: string) =>
    ({
      value,
      hidden: true,
      focus: vi.fn(),
      select: vi.fn(),
    }) as unknown as HTMLInputElement
  return { mark, announce, clipboard, writeText, field }
}

test('a refused earlier write cannot reveal a field over the newer choice', async () => {
  const e = setup(),
    first = Promise.withResolvers<void>()
  e.writeText
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(undefined)
  const old = e.field('old'),
    next = e.field('next')
  const waiting = e.clipboard.copy('share-url', old)
  await e.clipboard.copy('viewer-page-url', next)
  first.reject(Error('refused'))
  await waiting
  expect(e.writeText.mock.calls).toEqual([['old'], ['next']])
  expect(e.mark).toHaveBeenCalledExactlyOnceWith('viewer-page-url', true)
  expect(old.hidden).toBe(true)
  expect(old.select).not.toHaveBeenCalled()
  vi.advanceTimersByTime(2000)
  expect(e.mark).toHaveBeenLastCalledWith('viewer-page-url', false)
  expect(e.announce).toHaveBeenLastCalledWith(false)
})

test('the current refusal selects the field and leaving silences all outstanding writes and feedback', async () => {
  const e = setup(),
    field = e.field('code')
  e.writeText.mockRejectedValueOnce(Error('refused'))
  await e.clipboard.copy('embed-code', field)
  expect(field.hidden).toBe(false)
  expect(field.focus).toHaveBeenCalledOnce()
  expect(field.select).toHaveBeenCalledOnce()
  e.writeText.mockResolvedValueOnce(undefined)
  await e.clipboard.copy('share-url', e.field('link'))
  const pending = Promise.withResolvers<void>()
  e.writeText.mockReturnValueOnce(pending.promise)
  const waiting = e.clipboard.copy('embed-code', field)
  e.clipboard.reset()
  pending.resolve()
  await waiting
  vi.runAllTimers()
  expect(e.mark.mock.calls).toEqual([
    ['share-url', true],
    ['share-url', false],
  ])
  expect(e.announce.mock.calls).toEqual([[true], [false]])
})

test('a frame report changing the page during a write cannot select the new page as a fallback', async () => {
  const e = setup()
  const first = Promise.withResolvers<void>()
  e.writeText.mockReturnValue(first.promise)
  const field = e.field('https://slide.example/@owner/talk/2')
  const waiting = e.clipboard.copy('viewer-page-url', field)
  field.value = 'https://slide.example/@owner/talk/3'
  first.reject(Error('unavailable'))
  await waiting
  expect(field.hidden).toBe(true)
  expect(field.focus).not.toHaveBeenCalled()
})
