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

function retryScheduler() {
  const tasks: {
    callback: () => void
    delayMs: number
    cancel: ReturnType<typeof vi.fn>
  }[] = []
  function schedule(callback: () => void, delayMs: number) {
    const cancel = vi.fn()
    tasks.push({ callback, delayMs, cancel })
    return cancel
  }
  return { tasks, schedule }
}

test.each(['null', 'exception'])(
  'F49-AC47: Given a mint failure (%s), When the scheduled retry succeeds, Then the frame submits its new token',
  async (failure) => {
    const f = frame(1)
    const { root } = setup(f)
    const { tasks, schedule } = retryScheduler()
    const mint = vi.fn().mockResolvedValue('fresh')
    if (failure === 'null') mint.mockResolvedValueOnce(null)
    else
      mint.mockImplementationOnce(() => {
        throw new Error('offline')
      })
    const submit = vi.fn()
    observeReadingLaunches(root, launch, { mint, submit, schedule })
    await Promise.resolve()
    expect(tasks.map((task) => task.delayMs)).toEqual([1000])
    expect(mint).toHaveBeenCalledOnce()
    tasks[0].callback()
    await Promise.resolve()
    expect(mint).toHaveBeenCalledTimes(2)
    expect(submit.mock.calls).toEqual([[f, launch.action, 1, 'fresh']])
    expect(tasks).toHaveLength(1)
  },
)

test('F49-AC47: Given a failing mint, When all three retries fail, Then the frame stays blank without further retries', async () => {
  const { root } = setup(frame(1))
  const { tasks, schedule } = retryScheduler()
  const mint = vi.fn().mockResolvedValue(null)
  const submit = vi.fn()
  observeReadingLaunches(root, launch, { mint, submit, schedule })
  for (const [index, delay] of [1000, 3000, 9000].entries()) {
    await Promise.resolve()
    expect(tasks).toHaveLength(index + 1)
    expect(tasks[index].delayMs).toBe(delay)
    tasks[index].callback()
  }
  await Promise.resolve()
  expect(tasks).toHaveLength(3)
  expect(mint).toHaveBeenCalledTimes(4)
  expect(submit).not.toHaveBeenCalled()
})

test.each(['removed', 'disposed'])(
  'F49-AC47: Given pending retries, When frames are %s, Then their retries are cancelled and late callbacks do nothing',
  async (reason) => {
    const { root, frames, notify } = setup(frame(1), frame(2))
    const { tasks, schedule } = retryScheduler()
    const mint = vi.fn().mockResolvedValue(null)
    const stop = observeReadingLaunches(root, launch, {
      mint,
      submit: vi.fn(),
      schedule,
    })
    await expect.poll(() => tasks.length).toBe(2)
    if (reason === 'removed') {
      frames.shift()
      notify()
      expect(tasks[1].cancel).not.toHaveBeenCalled()
    } else stop()
    for (const task of reason === 'removed' ? tasks.slice(0, 1) : tasks) {
      expect(task.cancel).toHaveBeenCalledOnce()
      task.callback()
    }
    expect(mint).toHaveBeenCalledTimes(2)
  },
)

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
    const { tasks, schedule } = retryScheduler()
    observeReadingLaunches(root, launch, { mint, submit, schedule })
    await expect.poll(() => submit.mock.calls.length).toBe(1)
    expect(tasks.map((task) => task.delayMs)).toEqual([1000])
    expect(submit.mock.calls[0][0]).toBe(frames[1])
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
