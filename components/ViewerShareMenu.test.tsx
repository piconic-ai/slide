import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ViewerShareMenu } from './ViewerShareMenu'

afterEach(() => vi.unstubAllGlobals())

test('a clipboard refusal after leaving the viewer cannot select its URL, and a new refusal can still offer manual copying', async () => {
  const url = 'https://slide.example/@owner/talk'
  const host = new EventTarget()
  const first = Promise.withResolvers<void>()
  const writeText = vi
    .fn<(value: string) => Promise<void>>()
    .mockReturnValueOnce(first.promise)
    .mockRejectedValueOnce(new Error('Denied again'))
  vi.stubGlobal('window', host)
  vi.stubGlobal('navigator', { clipboard: { writeText } })
  const field = {
    value: url,
    isConnected: true,
    hidden: false,
    focus: vi.fn(),
    select: vi.fn(),
  }
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ViewerShareMenu({ title: 'Talk', url, embedCode: null, lang: 'en' }),
    dispose,
  }))
  try {
    if (!isValidElement(tree)) throw new Error('Missing share menu')
    tree.props.ref({
      querySelector: (selector: string) =>
        selector === '#share-url' ? field : null,
    })
    const items = tree.children
      .filter(isValidElement)
      .find((node) => node.props.className === 'menu-items')
    const button = items?.children
      .filter(isValidElement)
      .find((node) => node.props['data-viewer-copy'] === 'share-url')
    if (!button) throw new Error('Missing URL copy button')

    button.props.onClick()
    host.dispatchEvent(new Event('pagehide'))
    first.reject(new Error('Denied'))
    await first.promise.catch(() => {})
    expect(writeText).toHaveBeenCalledWith(url)
    expect(field.focus).not.toHaveBeenCalled()
    expect(field.select).not.toHaveBeenCalled()

    host.dispatchEvent(new Event('pageshow'))
    button.props.onClick()
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(field.focus).toHaveBeenCalledOnce()
    expect(field.select).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
})
