import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { CopyField } from './CopyField'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function mountField() {
  const host = new EventTarget()
  const write = vi.fn<(value: string) => Promise<void>>()
  vi.stubGlobal('window', host)
  vi.stubGlobal('navigator', { clipboard: { writeText: write } })
  const field = {
    value: 'https://slide.example/mcp',
    isConnected: true,
    focus: vi.fn(),
    select: vi.fn(),
  }
  const { tree, dispose } = createRoot((dispose) => ({
    tree: CopyField({
      id: 'mcp',
      value: field.value,
      label: 'Copy',
      copied: 'Copied',
    }),
    dispose,
  }))
  if (!isValidElement(tree)) throw new Error('Missing copy field')
  const elements = tree.children.filter(isValidElement)
  const input = elements.find((node) => node.props.id === 'mcp')
  const button = elements.find((node) => node.props.type === 'button')
  if (!input || !button) throw new Error('Missing copy controls')
  input.props.ref(field)
  const copy = (): Promise<void> => button.props.onClick()
  return { copy, dispose, field, host, write }
}

test('A denied copy selects the current value for manual copying, and a successful retry expires its confirmation', async () => {
  vi.useFakeTimers()
  const { copy, dispose, field, write } = mountField()
  try {
    write.mockRejectedValueOnce(new Error('Denied'))
    await copy()
    expect(write).toHaveBeenCalledWith(field.value)
    expect(field.focus).toHaveBeenCalledOnce()
    expect(field.select).toHaveBeenCalledOnce()

    write.mockResolvedValueOnce(undefined)
    await copy()
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    dispose()
  }
})

test.each(['retry', 'change', 'leave', 'disconnect', 'dispose'])(
  'A delayed clipboard refusal after %s leaves focus and selection alone',
  async (reason) => {
    const { copy, dispose, field, host, write } = mountField()
    const first = Promise.withResolvers<void>()
    write.mockReturnValueOnce(first.promise)
    const pending = copy()
    if (reason === 'retry') {
      write.mockResolvedValueOnce(undefined)
      await copy()
    }
    if (reason === 'change') field.value += '?server=other'
    if (reason === 'leave') host.dispatchEvent(new Event('pagehide'))
    if (reason === 'disconnect') field.isConnected = false
    if (reason === 'dispose') dispose()
    first.reject(new Error('Denied'))
    await pending
    expect(field.focus).not.toHaveBeenCalled()
    expect(field.select).not.toHaveBeenCalled()
    if (reason !== 'dispose') dispose()
  },
)
