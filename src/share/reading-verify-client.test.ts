import { afterEach, expect, test, vi } from 'vitest'
import { verifyReadingFrames } from './reading-verify-client'

const origin = 'https://deck.example'
const ready = { type: 'slide:page' }
const turn = { type: 'slide:turn', turn: 'next' }
const sign = (id: number, signature: unknown) => ({
  type: 'slide:sign',
  id,
  signature,
})
class Frame {
  dataset: { verifying?: string } = {}
  contentWindow = { postMessage: vi.fn() }
  constructor(readonly page: number) {}
  closest(selector: string) {
    return selector === '.reading-page' ? this.page : null
  }
  matches(selector: string) {
    return selector === 'iframe.reading-frame'
  }
  querySelectorAll() {
    return []
  }
  requestId() {
    const [message, target] = this.contentWindow.postMessage.mock.lastCall ?? []
    expect(target).toBe(origin)
    expect(message).toEqual({
      type: 'slide:sign-request',
      id: expect.any(Number),
    })
    return message.id as number
  }
}

function setup(...frames: Frame[]) {
  const events = new EventTarget()
  vi.stubGlobal('window', events)
  vi.stubGlobal('Element', Frame)
  vi.stubGlobal('HTMLIFrameElement', Frame)
  const disconnect = vi.fn()
  const observe = vi.fn()
  type Change = { addedNodes: Frame[]; removedNodes: Frame[] }
  let notify = (_changes: Change[]) => {}
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(callback: typeof notify) {
        notify = callback
      }
      observe = observe
      disconnect = disconnect
    },
  )
  const pages = {
    children: [1, 2, 3, 4],
    querySelectorAll: () => frames,
    contains: (f: Frame) => frames.includes(f),
  }
  const tasks: {
    callback: () => void
    delay: number
    cancel: ReturnType<typeof vi.fn>
  }[] = []
  const stop = verifyReadingFrames(
    pages as unknown as HTMLElement,
    origin,
    () => ['a', 'b', 'c'],
    {
      schedule(callback, delay) {
        const cancel = vi.fn()
        tasks.push({ callback, delay, cancel })
        return cancel
      },
    },
  )
  expect(observe).toHaveBeenCalledWith(pages, {
    childList: true,
    subtree: true,
  })
  function send(frame: Frame, data: unknown, from = origin) {
    events.dispatchEvent(
      Object.assign(new Event('message'), {
        source: frame.contentWindow,
        origin: from,
        data,
      }),
    )
  }
  return { frames, notify, stop, send, tasks, disconnect }
}
afterEach(() => vi.unstubAllGlobals())

test('F49-AC49: Given a newly added frame, When it waits for its first page message, Then it stays hidden and sends nothing until ready', () => {
  const f = new Frame(3)
  const { frames, notify, send, tasks } = setup()
  frames.push(f)
  const changes = [{ addedNodes: [f], removedNodes: [] }]
  notify(changes)
  notify(changes)
  send(f, sign(1, 'a'))
  expect(tasks).toHaveLength(1)
  expect(f.dataset.verifying).toBe('')
  expect(f.contentWindow.postMessage).not.toHaveBeenCalled()
  send(f, ready)
  send(f, ready)
  f.requestId()
  expect(f.contentWindow.postMessage).toHaveBeenCalledTimes(1)
})

test.each([
  [3, 'c'],
  [2, 'c'],
  [4, 'a'],
] as const)(
  'F49-AC49: Given target page %i, When signature %s matches or cannot reach it, Then the frame appears without turning',
  (page, signature) => {
    const f = new Frame(page)
    const { send } = setup(f)
    send(f, ready)
    send(f, sign(f.requestId(), signature))
    expect(f.dataset.verifying).toBeUndefined()
    expect(f.contentWindow.postMessage).toHaveBeenCalledTimes(1)
  },
)

test.each(['c', 'a'])(
  'F49-AC49: Given the third frame starts on page one, When two turns yield final signature %s, Then each turn is verified and the frame appears',
  (last) => {
    const f = new Frame(3)
    const { send } = setup(f)
    send(f, ready)
    let id = f.requestId()
    for (const signature of ['a', last === 'c' ? 'b' : 'a']) {
      send(f, sign(id, signature))
      expect(f.dataset.verifying).toBe('')
      expect(f.contentWindow.postMessage.mock.calls.at(-2)).toEqual([
        turn,
        origin,
      ])
      const next = f.requestId()
      expect(next).toBeGreaterThan(id)
      id = next
    }
    send(f, sign(id, last))
    expect(f.dataset.verifying).toBeUndefined()
    expect(f.contentWindow.postMessage).toHaveBeenCalledTimes(5)
  },
)

test.each(['ready', 'signature'])(
  'F49-AC49: Given a pending %s message, When its deadline expires, Then the frame appears and ignores late messages',
  (phase) => {
    const f = new Frame(3)
    const { tasks, send } = setup(f)
    if (phase === 'signature') {
      send(f, ready)
      expect(tasks[0].cancel).toHaveBeenCalledOnce()
    }
    const task = tasks[tasks.length - 1]
    expect(task.delay).toBe(phase === 'ready' ? 10000 : 5000)
    task.callback()
    expect(f.dataset.verifying).toBeUndefined()
    const count = f.contentWindow.postMessage.mock.calls.length
    send(f, ready)
    if (count) send(f, sign(f.requestId(), 'a'))
    expect(f.contentWindow.postMessage).toHaveBeenCalledTimes(count)
  },
)

test('F49-AC49: Given two frames, When replies have the wrong origin, source, ID or signature type, Then only each matching reply advances its frame', () => {
  const a = new Frame(1),
    b = new Frame(2)
  const { send, tasks } = setup(a, b)
  send(a, ready, 'https://other.example')
  send(new Frame(1), ready)
  expect(tasks).toHaveLength(2)
  send(a, ready)
  send(b, ready)
  const first = a.requestId(),
    second = b.requestId()
  expect(second).toBeGreaterThan(first)
  send(b, sign(first, 'a'))
  send(a, sign(second, 'a'))
  send(a, sign(first, 42))
  send(a, sign(first, 'a'), 'https://other.example')
  expect(tasks).toHaveLength(4)
  expect(a.dataset.verifying).toBe('')
  expect(b.dataset.verifying).toBe('')
  send(b, sign(second, 'b'))
  expect(b.dataset.verifying).toBeUndefined()
  expect(a.dataset.verifying).toBe('')
  send(a, sign(first, 'a'))
  expect(a.dataset.verifying).toBeUndefined()
})

test.each(['removed', 'stopped'])(
  'F49-AC49: Given two pending frames, When they are %s, Then their timers are cancelled and late messages send nothing',
  (reason) => {
    const a = new Frame(2),
      b = new Frame(3)
    const { frames, notify, tasks, send, stop, disconnect } = setup(a, b)
    send(a, ready)
    const id = a.requestId()
    if (reason === 'removed') {
      frames.splice(0)
      notify([{ addedNodes: [], removedNodes: [a, b] }])
    } else {
      stop()
      expect(disconnect).toHaveBeenCalledOnce()
    }
    for (const task of tasks) expect(task.cancel).toHaveBeenCalledOnce()
    expect(a.dataset.verifying).toBeUndefined()
    expect(b.dataset.verifying).toBeUndefined()
    send(b, ready)
    send(a, sign(id, 'a'))
    expect(a.contentWindow.postMessage).toHaveBeenCalledTimes(1)
    expect(b.contentWindow.postMessage).not.toHaveBeenCalled()
  },
)
