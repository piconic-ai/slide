import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ExternalSlidePreview } from './ExternalSlidePreview'

// Hydration assigns refs before mount callbacks run; replay that order here.
const mounts = vi.hoisted(() => [] as Array<() => void>)
vi.mock('@barefootjs/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@barefootjs/client')>()),
  onMount: (fn: () => void) => {
    mounts.push(fn)
  },
}))

afterEach(() => {
  mounts.length = 0
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

type Field = { name: string; disabled: boolean; required: boolean }

function mountPreview(value: string, defaultValue = '') {
  vi.useFakeTimers()
  vi.stubGlobal('location', { origin: 'https://slide.example' })
  const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
  vi.stubGlobal('fetch', fetch)
  const input = { name: 'url', value, defaultValue }
  const title: Field = { name: 'title', disabled: false, required: true }
  const year: Field = { name: 'year', disabled: false, required: false }
  const fields = { hidden: false, querySelectorAll: () => [title, year] }
  const root = {
    querySelector: (selector: string) =>
      selector === 'input[name=url]' ? input : fields,
  }
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ExternalSlidePreview({
      initialPreview: 'Saved deck · @alice',
      endpoint: '/communities/c/slides/preview',
      help: 'Hosted here',
    }),
    dispose,
  }))
  if (!isValidElement(tree)) throw new Error('Missing preview')
  tree.props.ref(root)
  for (const mount of mounts) mount()
  const type = (next: string, target: unknown = input) => {
    input.value = next
    tree.props.onInput({ target })
  }
  return { dispose, fetch, fields, input, title, type, year }
}

test('Given a saved hosted slide, When the form hydrates unchanged, Then the external fields are disabled without asking for a new preview', async () => {
  const { dispose, fetch, fields, title, year } = mountPreview(
    'https://slide.example/@alice/deck',
    'https://slide.example/@alice/deck',
  )
  try {
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).not.toHaveBeenCalled()
    expect(fields.hidden).toBe(true)
    expect([title.disabled, year.disabled, title.required]).toEqual([
      true,
      true,
      false,
    ])
  } finally {
    dispose()
  }
})

test('Given a typed hosted slide URL, When typing pauses, Then only the latest URL without its query is looked up', async () => {
  const { dispose, fetch, type } = mountPreview('')
  try {
    fetch.mockResolvedValue(Response.json({ title: 'Deck', author: 'alice' }))
    type('https://slide.example/@alice/first')
    const first = fetch.mock.calls.length
    type('https://slide.community/@alice/deck?page=2#3')
    await vi.advanceTimersByTimeAsync(250)
    expect(first).toBe(0)
    expect(fetch).toHaveBeenCalledOnce()
    const [url] = fetch.mock.calls[0]!
    expect(new URL(url, 'https://slide.example').searchParams.get('url')).toBe(
      'https://slide.community/@alice/deck',
    )
  } finally {
    dispose()
  }
})

test('Given a pending lookup, When the URL becomes external, Then the request is aborted and the external fields come back required', async () => {
  const { dispose, fetch, fields, title, type } = mountPreview('')
  try {
    let signal: AbortSignal | undefined
    fetch.mockImplementation((_url, init) => {
      signal = init.signal ?? undefined
      return new Promise<Response>(() => {})
    })
    type('https://slide.example/@alice/deck')
    await vi.advanceTimersByTimeAsync(250)
    expect(fields.hidden).toBe(true)
    type('https://speakerdeck.com/alice/deck')
    expect(signal?.aborted).toBe(true)
    expect(fields.hidden).toBe(false)
    expect([title.disabled, title.required]).toEqual([false, true])
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
})

test.each([
  ['a failed answer', () => Promise.resolve(new Response('', { status: 404 }))],
  ['a network error', () => Promise.reject(new TypeError('offline'))],
  ['an unexpected body', () => Promise.resolve(Response.json({ title: 1 }))],
])(
  'Given %s, When a hosted slide is looked up, Then the form stays usable',
  async (_name, answer) => {
    const { dispose, fetch, fields, type } = mountPreview('')
    try {
      fetch.mockImplementation(answer)
      type('https://slide.example/@alice/deck')
      await vi.advanceTimersByTimeAsync(250)
      expect(fetch).toHaveBeenCalledOnce()
      expect(fields.hidden).toBe(true)
    } finally {
      dispose()
    }
  },
)

test('Given a hosted URL with credentials or input from another field, When typing, Then nothing is looked up', async () => {
  const { dispose, fetch, type } = mountPreview('')
  try {
    type('https://user:secret@slide.example/@alice/deck')
    type('https://slide.example/@alice/deck', { name: 'title' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).not.toHaveBeenCalled()
  } finally {
    dispose()
  }
})

test('Given a scheduled lookup, When the form is removed, Then no request is sent', async () => {
  const { dispose, fetch, type } = mountPreview('')
  type('https://slide.example/@alice/deck')
  dispose()
  await vi.advanceTimersByTimeAsync(1000)
  expect(fetch).not.toHaveBeenCalled()
})
