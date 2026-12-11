import { createRoot } from '@barefootjs/client'
import { isValidElement } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ExternalSlidePreview } from './ExternalSlidePreview'

// Hydration assigns refs before mount callbacks run; replay that order here.
const mounts = vi.hoisted(() => [] as Array<() => void>)
// The test renders once, so the preview text is read from its signal.
const signals = vi.hoisted(() => [] as Array<[unknown, () => unknown]>)
vi.mock('@barefootjs/client', async (importOriginal) => {
  const client = await importOriginal<typeof import('@barefootjs/client')>()
  return {
    ...client,
    onMount: (fn: () => void) => {
      mounts.push(fn)
    },
    createSignal: <T,>(value: T) => {
      const signal = client.createSignal(value)
      signals.push([value, signal[0]])
      return signal
    },
  }
})

afterEach(() => {
  mounts.length = 0
  signals.length = 0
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
  const label = signals.find(
    ([initial]) => initial === 'Saved deck · @alice',
  )![1]
  return { dispose, fetch, fields, input, label, title, type, year }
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

test('F46-AC41: Given a typed hosted slide URL, When typing pauses, Then only the latest URL without its query is looked up', async () => {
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

test('Given a hosted slide URL, When its lookup answers, Then the preview names the deck and its author', async () => {
  const { dispose, fetch, label, type } = mountPreview('')
  try {
    fetch.mockResolvedValue(Response.json({ title: 'Deck', author: 'alice' }))
    type('https://slide.example/@alice/deck')
    await vi.advanceTimersByTimeAsync(249)
    expect(fetch).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledOnce()
    expect(label()).toBe('Deck · @alice')
  } finally {
    dispose()
  }
})

test('F46-AC41: Given a pending lookup, When the URL changes, Then its late answer is dropped and the external fields come back required', async () => {
  const { dispose, fetch, fields, label, title, type } = mountPreview('')
  try {
    const late = Promise.withResolvers<Response>()
    fetch.mockReturnValueOnce(late.promise)
    type('https://slide.example/@alice/deck')
    await vi.advanceTimersByTimeAsync(250)
    expect(fields.hidden).toBe(true)
    expect([title.disabled, title.required]).toEqual([true, false])
    type('https://speakerdeck.com/alice/deck')
    expect(fields.hidden).toBe(false)
    expect([title.disabled, title.required]).toEqual([false, true])
    late.resolve(Response.json({ title: 'Old', author: 'alice' }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).toHaveBeenCalledOnce()
    expect(label()).toBe('')
  } finally {
    dispose()
  }
})

test('F46-AC41: Given a late answer was dropped, When the same hosted slide is typed again with a query and fragment, Then it is looked up again without them and the preview names the slide', async () => {
  const { dispose, fetch, label, type } = mountPreview('')
  try {
    const slide = 'https://slide.example/@owner/single'
    const late = Promise.withResolvers<Response>()
    fetch.mockReturnValueOnce(late.promise)
    type(slide)
    await vi.advanceTimersByTimeAsync(250)
    type('https://example.org/external')
    late.resolve(Response.json({ title: 'Old', author: 'owner' }))
    await vi.advanceTimersByTimeAsync(1000)
    expect(label()).toBe('')
    expect(fetch).toHaveBeenCalledOnce()

    fetch.mockResolvedValueOnce(
      Response.json({ title: 'Single', author: 'owner' }),
    )
    type(slide + '?from=card#page')
    await vi.advanceTimersByTimeAsync(250)
    expect(fetch).toHaveBeenCalledTimes(2)
    const [url] = fetch.mock.calls[1]!
    expect(new URL(url, slide).searchParams.get('url')).toBe(slide)
    expect(label()).toBe('Single · @owner')
  } finally {
    dispose()
  }
})

test('F46-AC41: Given an abandoned lookup still in flight, When the same hosted slide is typed again and the answer arrives, Then the preview names the slide', async () => {
  const { dispose, fetch, fields, label, type } = mountPreview('')
  try {
    const slide = 'https://slide.example/@owner/single'
    const late = Promise.withResolvers<Response>()
    fetch.mockImplementation(async () => (await late.promise).clone())
    type(slide)
    await vi.advanceTimersByTimeAsync(250)
    type('https://example.org/external')
    type(slide)
    await vi.advanceTimersByTimeAsync(250)
    late.resolve(Response.json({ title: 'Single', author: 'owner' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(label()).toBe('Single · @owner')
    expect(fields.hidden).toBe(true)
  } finally {
    dispose()
  }
})

test('Given a pending lookup, When another hosted URL is typed, Then only the newer answer is shown', async () => {
  const { dispose, fetch, label, type } = mountPreview('')
  try {
    const first = Promise.withResolvers<Response>()
    fetch
      .mockReturnValueOnce(first.promise)
      .mockResolvedValueOnce(Response.json({ title: 'New', author: 'bob' }))
    type('https://slide.example/@alice/old')
    await vi.advanceTimersByTimeAsync(250)
    type('https://slide.example/@bob/new')
    await vi.advanceTimersByTimeAsync(250)
    expect(label()).toBe('New · @bob')
    first.resolve(Response.json({ title: 'Old', author: 'alice' }))
    await vi.advanceTimersByTimeAsync(0)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(label()).toBe('New · @bob')
  } finally {
    dispose()
  }
})

test('Given a pending lookup, When the form is removed, Then its answer changes nothing', async () => {
  const { dispose, fetch, label, type } = mountPreview('')
  const late = Promise.withResolvers<Response>()
  fetch.mockReturnValueOnce(late.promise)
  type('https://slide.example/@alice/deck')
  await vi.advanceTimersByTimeAsync(250)
  dispose()
  late.resolve(Response.json({ title: 'Deck', author: 'alice' }))
  await vi.advanceTimersByTimeAsync(0)
  expect(label()).toBe('')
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
