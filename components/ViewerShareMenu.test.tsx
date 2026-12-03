import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ViewerShareMenu } from './ViewerShareMenu'

afterEach(() => vi.unstubAllGlobals())

function findButton(
  node: unknown,
  attr: string,
  value: string,
): (() => void) | undefined {
  if (!isValidElement(node)) return
  if (node.props[attr] === value) return node.props.onClick
  for (const child of node.children) {
    const found = findButton(child, attr, value)
    if (found) return found
  }
}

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
    const copy = findButton(tree, 'data-viewer-copy', 'share-url')
    if (!copy) throw new Error('Missing URL copy button')

    copy()
    host.dispatchEvent(new Event('pagehide'))
    first.reject(new Error('Denied'))
    await first.promise.catch(() => {})
    expect(writeText).toHaveBeenCalledWith(url)
    expect(field.focus).not.toHaveBeenCalled()
    expect(field.select).not.toHaveBeenCalled()

    host.dispatchEvent(new Event('pageshow'))
    copy()
    await Promise.resolve()
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(field.focus).toHaveBeenCalledOnce()
    expect(field.select).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
})

test('the page and embed copy controls send their own values and native sharing uses the deck title and URL', async () => {
  const url = 'https://slide.example/@owner/talk'
  const page = url + '/4'
  const embed =
    '<iframe src="https://slide.example/embed/@owner/talk"></iframe>'
  const writeText = vi
    .fn<(value: string) => Promise<void>>()
    .mockResolvedValue(undefined)
  const share = vi.fn().mockRejectedValue(new Error('Dismissed'))
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('navigator', { clipboard: { writeText }, share })
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ViewerShareMenu({ title: 'Talk', url, embedCode: embed, lang: 'en' }),
    dispose,
  }))
  try {
    if (!isValidElement(tree)) throw new Error('Missing share menu')
    const fields = new Map([
      ['#viewer-page-url', { value: url, isConnected: true }],
      ['#embed-code', { value: embed, isConnected: true }],
    ])
    tree.props.ref({
      querySelector: (selector: string) => fields.get(selector),
    })
    const copyPage = findButton(tree, 'data-viewer-copy', 'viewer-page-url')
    const copyEmbed = findButton(tree, 'data-viewer-copy', 'embed-code')
    const useDevice = findButton(tree, 'data-viewer-native-share', '')
    if (!copyPage || !copyEmbed || !useDevice)
      throw new Error('Missing share controls')
    useDevice()
    await Promise.resolve()
    fields.set('#viewer-page-url', { value: page, isConnected: true })
    copyPage()
    await Promise.resolve()
    copyEmbed()
    await Promise.resolve()
    expect(writeText.mock.calls).toEqual([[page], [embed]])
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: 'Talk', url })
  } finally {
    dispose()
  }
})
