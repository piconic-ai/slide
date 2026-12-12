import { afterEach, expect, test, vi } from 'vitest'
import { observeReadingLaunches } from './reading-launch-client'

const launch = {
  mintPath: '/api/slides/talk/preview-launch',
  deploymentId: 'version',
  action: 'https://deck.example/_preview/launch?lang=ja',
}
class Frame {
  name: string
  dataset: { launchPage: string }
  constructor(page: number) {
    this.name = 'reading-frame-' + page
    this.dataset = { launchPage: String(page) }
  }
  matches() {
    return true
  }
  querySelectorAll() {
    return []
  }
}
function frame(page: number) {
  return new Frame(page) as unknown as HTMLIFrameElement
}
function setup(...frames: HTMLIFrameElement[]) {
  vi.stubGlobal('Element', Frame)
  vi.stubGlobal('HTMLIFrameElement', Frame)
  type Changes = {
    addedNodes: HTMLIFrameElement[]
    removedNodes: HTMLIFrameElement[]
  }[]
  let notify = (_records: Changes) => {}
  let previous = [...frames]
  const disconnect = vi.fn()
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: (records: Changes) => void) {
        notify = callback
      }
      observe() {}
      disconnect = disconnect
    },
  )
  const root = {
    closest: () => null,
    querySelectorAll: () => frames,
    contains: (f: HTMLIFrameElement) => frames.includes(f),
  } as unknown as HTMLElement
  return {
    frames,
    root,
    notify() {
      notify([
        {
          addedNodes: frames.filter((f) => !previous.includes(f)),
          removedNodes: previous.filter((f) => !frames.includes(f)),
        },
      ])
      previous = [...frames]
    },
    disconnect,
  }
}
afterEach(() => vi.unstubAllGlobals())

test('F49-AC47: Given two added frames, When tokens arrive, Then each submits once in order with its page, action and token', async () => {
  const { frames, root, notify } = setup()
  let release!: (token: string) => void
  const first = new Promise<string>((resolve) => {
    release = resolve
  })
  const mint = vi.fn().mockReturnValueOnce(first).mockResolvedValue('second')
  const submit = vi.fn()
  const stop = observeReadingLaunches(root, launch, { mint, submit })
  frames.push(frame(2), frame(3))
  notify()
  notify()
  expect(mint.mock.calls).toEqual([[launch.mintPath, launch.deploymentId]])
  release('first')
  await expect.poll(() => submit.mock.calls.length).toBe(2)
  expect(submit.mock.calls).toEqual([
    [frames[0], launch.action, 2, 'first'],
    [frames[1], launch.action, 3, 'second'],
  ])
  expect(submit.mock.invocationCallOrder[0]).toBeLessThan(
    mint.mock.invocationCallOrder[1],
  )
  notify()
  expect(mint).toHaveBeenCalledTimes(2)
  expect(frames.map((f) => f.dataset.launched)).toEqual(['', ''])
  stop()
})
test.each(['null', 'exception'])(
  'F49-AC47: Given a mint returning %s, When the frame is replaced, Then only its replacement submits',
  async (failure) => {
    const old = frame(1)
    const { frames, root, notify } = setup(old, frame(2))
    const mint = vi.fn().mockResolvedValue('fresh')
    if (failure === 'null') mint.mockResolvedValueOnce(null)
    else mint.mockRejectedValueOnce(new Error('offline'))
    const submit = vi.fn()
    observeReadingLaunches(root, launch, { mint, submit })
    await expect.poll(() => submit.mock.calls.length).toBe(1)
    notify()
    expect(mint).toHaveBeenCalledTimes(2)
    frames[0] = frame(1)
    notify()
    await expect.poll(() => submit.mock.calls.length).toBe(2)
    expect(submit.mock.calls.map(([f]) => f)).toEqual([frames[1], frames[0]])
    expect(old.dataset.launched).toBeUndefined()
  },
)
test.each(['removed', 'disposed'])(
  'F49-AC47: Given a pending mint, When its frame is %s, Then its token is discarded',
  async (reason) => {
    const { root, frames, notify, disconnect } = setup(frame(1))
    let release!: (token: string) => void
    const pending = new Promise<string>((resolve) => {
      release = resolve
    })
    const mint = vi.fn(() => pending)
    const submit = vi.fn()
    const stop = observeReadingLaunches(root, launch, { mint, submit })
    if (reason === 'removed') frames.pop()
    else {
      stop()
      frames.push(frame(2))
      expect(disconnect).toHaveBeenCalledOnce()
    }
    notify()
    release('late')
    await pending
    expect(submit).not.toHaveBeenCalled()
    expect(mint).toHaveBeenCalledOnce()
  },
)
test('F49-AC47: Given a preview frame, When the same-origin mint succeeds, Then a temporary form posts its token to the named frame and preserves the language', async () => {
  const f = frame(5)
  const { root } = setup(f)
  const fetch = vi
    .fn()
    .mockResolvedValue({ ok: true, json: async () => ({ token: 'ticket' }) })
  vi.stubGlobal('fetch', fetch)
  const form = { appendChild: vi.fn(), submit: vi.fn(), remove: vi.fn() }
  const input = {}
  const body = { appendChild: vi.fn() }
  vi.stubGlobal('document', {
    body,
    createElement: (tag: string) => ({ form, input })[tag as 'form' | 'input'],
  })
  observeReadingLaunches(root, launch)
  await expect.poll(() => form.remove.mock.calls.length).toBe(1)
  expect(fetch).toHaveBeenCalledWith(launch.mintPath, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ deploymentId: launch.deploymentId }),
  })
  expect(form).toMatchObject({
    method: 'POST',
    target: f.name,
    action: launch.action + '&page=5',
  })
  expect(input).toEqual({ type: 'hidden', name: 'token', value: 'ticket' })
  expect(form.appendChild).toHaveBeenCalledWith(input)
  expect(body.appendChild).toHaveBeenCalledWith(form)
  expect(form.submit).toHaveBeenCalledOnce()
})
