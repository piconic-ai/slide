import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { DropZone } from '../../components/DropZone'
import { mark, stash } from './browser-client'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function controls(node: JSXNode, key: string): JSXNode | undefined {
  if (
    key in node.props ||
    (node.props.type === 'button' && node.props.children === key)
  )
    return node
  for (const child of node.children) {
    if (!isValidElement(child)) continue
    const found = controls(child, key)
    if (found) return found
  }
}

test('the file picker, sign-in mark, replacement, and page lifetime follow the current selection', async () => {
  const window = Object.assign(new EventTarget(), {
    slideSession: Promise.resolve({ signedIn: false }),
  })
  vi.stubGlobal('window', window)
  vi.stubGlobal('document', { activeElement: {} })
  vi.stubGlobal('location', new URL('https://slide.example/'))
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ signedIn: false })),
  )
  const file = new File(['<!doctype html><h1>Talk</h1>'], 'talk.html', {
    type: 'text/html',
  })
  const input = { files: [file], value: 'talk.html', click: vi.fn() }
  const focused = vi.fn()
  const zone = {
    contains: () => true,
    dispatchEvent: () => true,
    isConnected: true,
    querySelector: (selector: string) =>
      selector === '[data-drop-input]'
        ? input
        : { focus: () => focused(selector) },
  }
  vi.spyOn(stash, 'read').mockResolvedValue(null)
  const write = vi.spyOn(stash, 'write').mockResolvedValue()
  const clear = vi.spyOn(stash, 'clear').mockResolvedValue()
  const leaveMark = vi.spyOn(mark, 'leave').mockImplementation(() => {})
  const { root, dispose } = createRoot((dispose) => ({
    root: DropZone({
      lang: 'en',
      placement: 'upload',
      title: 'Upload',
      note: 'Choose',
    }),
    dispose,
  }))
  if (!isValidElement(root))
    throw new Error('The drop zone must render its section')
  const frame = controls(root, 'onDrop')!
  const choose = controls(root, 'data-drop-choose')!
  const chooser = controls(root, 'data-drop-input')!
  const signin = controls(root, 'data-drop-sign-in')!
  const drag = {
    preventDefault: vi.fn(),
    dataTransfer: { files: [file] },
  }
  root.props.ref(zone)
  await vi.waitFor(() => expect(stash.read).toHaveBeenCalledOnce())
  choose.props.onClick()
  expect(input.click).toHaveBeenCalledOnce()
  chooser.props.onChange({ target: input })
  expect(input.value).toBe('')
  await vi.waitFor(() =>
    expect(focused).toHaveBeenCalledWith('[data-drop-sign-in]'),
  )
  expect(write).toHaveBeenCalledOnce()
  signin.props.onClick()
  expect(leaveMark).toHaveBeenCalledWith(expect.any(String), expect.any(String))

  window.dispatchEvent(new Event('pagehide'))
  frame.props.onDragEnter(drag)
  frame.props.onDragLeave(drag)
  frame.props.onDrop(drag)
  expect(drag.preventDefault).toHaveBeenCalledTimes(2)
  expect(write).toHaveBeenCalledOnce()

  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  await vi.waitFor(() => expect(stash.read).toHaveBeenCalledTimes(2))
  frame.props.onDrop(drag)
  await vi.waitFor(() => expect(write).toHaveBeenCalledTimes(2))
  const another = controls(root, 'Choose another file')!
  await another.props.onClick()
  expect(clear).toHaveBeenCalledOnce()
  await vi.waitFor(() =>
    expect(focused).toHaveBeenCalledWith('[data-drop-choose]'),
  )
  signin.props.onClick()
  expect(leaveMark).toHaveBeenCalledOnce()

  dispose()
  window.dispatchEvent(
    Object.assign(new Event('pageshow'), { persisted: true }),
  )
  expect(stash.read).toHaveBeenCalledTimes(2)
})
