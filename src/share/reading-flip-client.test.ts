import { afterEach, expect, it, vi } from 'vitest'
import { MAX_PAGE } from './path'
import { openFlipFrame, startFlipCount } from './reading-flip-client'

const origin = 'https://deck.example'
const url = origin + '/talk/'
const page = { type: 'slide:page', page: 1 }
const sign = (id: number, signature: unknown) => ({
  type: 'slide:sign',
  id,
  signature,
})
const request = (id: number) => ({ type: 'slide:sign-request', id })
const turn = { type: 'slide:turn', turn: 'next' }

function setup() {
  const win = new EventTarget()
  vi.stubGlobal('window', win)
  const source = { postMessage: vi.fn() }
  const remove = vi.fn()
  const open = vi.fn(() => ({
    contentWindow: source as unknown as Window,
    remove,
  }))
  const timers: {
    fire(): void
    delay: number
    cancel: ReturnType<typeof vi.fn>
  }[] = []
  function schedule(fire: () => void, delay: number) {
    const cancel = vi.fn()
    timers.push({ fire, delay, cancel })
    return cancel
  }
  const report = vi.fn()
  const host = {} as HTMLElement
  const like = {} as HTMLIFrameElement
  const stop = startFlipCount(host, { url, origin, like }, report, {
    open,
    schedule,
  })
  function send(data: unknown, from = origin, sender: object = source) {
    win.dispatchEvent(
      Object.assign(new Event('message'), {
        origin: from,
        source: sender,
        data,
      }),
    )
  }
  function replies(...signatures: string[]) {
    send(page)
    signatures.forEach((signature, id) => send(sign(id, signature)))
  }
  return {
    send,
    replies,
    report,
    timers,
    source,
    remove,
    stop,
    open,
    host,
    like,
  }
}

afterEach(() => vi.unstubAllGlobals())

it('F49-AC49: Given three pages, When the last signature repeats, Then report each count and finish at three', () => {
  const s = setup()
  expect(s.open).toHaveBeenCalledWith(s.host, url + '#1', s.like)
  s.replies('a', 'a', 'b', 'c', 'c')
  expect(s.report.mock.calls.flat()).toEqual([
    { kind: 'pages', count: 1, signatures: ['a'] },
    { kind: 'pages', count: 2, signatures: ['a', 'b'] },
    { kind: 'pages', count: 3, signatures: ['a', 'b', 'c'] },
    { kind: 'done', count: 3, signatures: ['a', 'b', 'c'] },
  ])
  expect(s.source.postMessage.mock.calls).toEqual(
    [
      request(0),
      request(1),
      turn,
      request(2),
      turn,
      request(3),
      turn,
      request(4),
    ].map((message) => [message, origin]),
  )
  expect(s.timers.map((timer) => timer.delay)).toEqual([
    10000, 5000, 5000, 5000, 5000, 5000,
  ])
  for (const timer of s.timers) {
    expect(timer.cancel).toHaveBeenCalledTimes(1)
    timer.fire()
  }
  s.send(page)
  expect(s.report).toHaveBeenCalledTimes(4)
  expect(s.remove).toHaveBeenCalledTimes(1)
})

it('F49-AC49: Given two pages, When the deck wraps to the first, Then finish at two', () => {
  const s = setup()
  s.replies('a', 'a', 'b', 'a')
  expect(s.report).toHaveBeenLastCalledWith({
    kind: 'done',
    count: 2,
    signatures: ['a', 'b'],
  })
})

it('F49-AC49: Given an unstable deck, When the second signature differs, Then fail before turning', () => {
  const s = setup()
  s.replies('a', 'b')
  expect(s.report.mock.calls).toEqual([[{ kind: 'failed' }]])
  expect(s.source.postMessage.mock.calls).toEqual([
    [request(0), origin],
    [request(1), origin],
  ])
  expect(s.remove).toHaveBeenCalledTimes(1)
})

it.each(['ready', 'signature'])(
  'F49-AC49: Given a pending %s message, When its timer fires, Then fail and remove the frame',
  (stage) => {
    const s = setup()
    if (stage === 'signature') s.send(page)
    const timer = s.timers[s.timers.length - 1]
    expect(timer.delay).toBe(stage === 'ready' ? 10000 : 5000)
    timer.fire()
    s.replies('a', 'a')
    timer.fire()
    expect(s.report.mock.calls).toEqual([[{ kind: 'failed' }]])
    expect(timer.cancel).toHaveBeenCalledTimes(1)
    expect(s.remove).toHaveBeenCalledTimes(1)
  },
)

it('F49-AC49: Given MAX_PAGE distinct pages, When one more appears, Then fail after reporting the limit', () => {
  const s = setup()
  s.replies('1', '1')
  for (let page = 2; page <= MAX_PAGE + 1; page++)
    s.send(sign(page, String(page)))
  expect(s.report.mock.calls.slice(-2)).toEqual([
    [
      {
        kind: 'pages',
        count: MAX_PAGE,
        signatures: Array.from({ length: MAX_PAGE }, (_, i) => String(i + 1)),
      },
    ],
    [{ kind: 'failed' }],
  ])
  expect(s.remove).toHaveBeenCalledTimes(1)
})

it('F49-AC49: Given a pending request, When unrelated or malformed messages arrive, Then wait for the matching reply', () => {
  const s = setup()
  s.send(page, 'https://other.example')
  s.send(page, origin, {})
  expect(s.source.postMessage).not.toHaveBeenCalled()
  s.send(page)
  s.send(page)
  s.send(sign(0, 'a'), 'https://other.example')
  s.send(sign(0, 'a'), origin, {})
  s.send(sign(1, 'a'))
  s.send(sign(0, 42))
  expect(s.source.postMessage.mock.calls).toEqual([[request(0), origin]])
  expect(s.timers[1].cancel).not.toHaveBeenCalled()
  s.send(sign(0, 'a'))
  expect(s.source.postMessage).toHaveBeenLastCalledWith(request(1), origin)
  s.stop()
})

it('F49-AC49: Given a pending signature, When stopped before the reply, Then cancel the timer and ignore late events', () => {
  const s = setup()
  s.send(page)
  s.stop()
  s.stop()
  s.send(sign(0, 'a'))
  s.timers[1].fire()
  expect(s.report).not.toHaveBeenCalled()
  expect(s.source.postMessage).toHaveBeenCalledTimes(1)
  expect(s.remove).toHaveBeenCalledTimes(1)
  expect(s.timers[1].cancel).toHaveBeenCalledTimes(1)
})

it.each(['public', 'owner'])(
  'F49-AC49: Given a %s deck, When opening the hidden frame, Then launch page one with the deck permissions',
  (access) => {
    const frame = { dataset: {}, setAttribute: vi.fn() }
    const createElement = vi.fn(() => frame)
    vi.stubGlobal('document', { createElement })
    const attributes: Record<string, string> = {
      sandbox: 'allow-scripts',
      allow: 'fullscreen',
      referrerpolicy: 'no-referrer',
    }
    const like = {
      src: access === 'public' ? url : '',
      dataset: { origin },
      getAttribute: (name: string) => attributes[name] ?? null,
    }
    const appendChild = vi.fn((child) => child)
    expect(
      openFlipFrame(
        { appendChild } as unknown as HTMLElement,
        url + '#1',
        like as unknown as HTMLIFrameElement,
      ),
    ).toBe(frame)
    expect(createElement).toHaveBeenCalledWith('iframe')
    expect(appendChild).toHaveBeenCalledWith(frame)
    for (const [name, value] of Object.entries(attributes))
      expect(frame.setAttribute).toHaveBeenCalledWith(name, value)
    expect(frame.setAttribute).toHaveBeenCalledWith('aria-hidden', 'true')
    expect(frame).toMatchObject({
      className: 'reading-probe',
      tabIndex: -1,
      inert: true,
    })
    if (access === 'public') expect(frame).toHaveProperty('src', url + '#1')
    else {
      expect(frame).not.toHaveProperty('src')
      expect(frame).toMatchObject({
        name: 'reading-flip',
        dataset: { launchPage: '1' },
      })
    }
  },
)
