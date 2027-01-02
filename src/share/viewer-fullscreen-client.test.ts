import { afterEach, expect, test, vi } from 'vitest'
import { viewerFullscreen } from './viewer-fullscreen-client'

afterEach(() => vi.unstubAllGlobals())

function viewer() {
  const window = new EventTarget()
  const edges = { hidden: true, dataset: {} as DOMStringMap }
  const doc = Object.assign(new EventTarget(), {
    fullscreenEnabled: true,
    documentElement: { style: { overflow: 'auto' } },
    querySelector: () => edges,
  })
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', doc)
  const result = Promise.withResolvers<void>()
  const frame = {
    isConnected: true,
    requestFullscreen: () => result.promise,
    focus: vi.fn(),
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
  }
  const exit = Object.assign(new EventTarget(), {
    hidden: true,
    focus: vi.fn(),
  })
  const button = {
    isConnected: true,
    focus: vi.fn(),
    closest: () => ({
      querySelector: (selector: string) =>
        selector.includes('iframe') ? frame : exit,
    }),
  }
  return {
    result,
    frame,
    exit,
    button,
    doc,
    edges,
    window,
    controls: viewerFullscreen(button as unknown as HTMLButtonElement)!,
  }
}

test('F49-AC70: Given the native fullscreen request fails, the reader can still open the matching frame and leave with focus and scrolling restored', async () => {
  const v = viewer()
  const opening = v.controls.open()
  v.result.reject(Error('unavailable'))
  await opening
  expect(v.exit.hidden).toBe(false)
  expect(v.exit.focus).toHaveBeenCalledOnce()
  expect(v.doc.documentElement.style.overflow).toBe('hidden')
  expect(v.edges.dataset.ground).toBe('stage')
  v.exit.dispatchEvent(new Event('click'))
  expect(v.edges.dataset.ground).toBe('page')
  expect(v.frame.removeAttribute).toHaveBeenCalledWith('data-pseudo-fullscreen')
  expect(v.button.focus).toHaveBeenCalledOnce()
  expect(v.doc.documentElement.style.overflow).toBe('auto')
})

test.each([true, false])(
  'Given a pending native request, a late result after disposal cannot focus or expand the old frame (%s)',
  async (success) => {
    const v = viewer()
    const opening = v.controls.open()
    v.controls.dispose()
    if (success) v.result.resolve()
    else v.result.reject(Error('unavailable'))
    await opening
    expect(v.frame.focus).not.toHaveBeenCalled()
    expect(v.frame.setAttribute).not.toHaveBeenCalled()
    expect(v.doc.documentElement.style.overflow).toBe('auto')
  },
)

test('Given the viewer has an article cover without a running frame, fullscreen is unavailable', () => {
  expect(
    viewerFullscreen({ closest: () => null } as unknown as HTMLButtonElement),
  ).toBeUndefined()
})
