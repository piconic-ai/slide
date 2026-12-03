import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, expect, test, vi } from 'vitest'
import { ExternalPlayerControls } from './ExternalPlayerControls'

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
  vi.unstubAllGlobals()
})

class FakeFrame {
  src = 'https://player.example/embed'
  focus = vi.fn()
  addEventListener = vi.fn()
  removeEventListener = vi.fn()
}

function elements(node: unknown): JSXNode[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement(node)) return []
  return [node, ...elements(node.children)]
}

function mountControls(
  props: Partial<Parameters<typeof ExternalPlayerControls>[0]>,
  sibling: unknown = new FakeFrame(),
) {
  vi.stubGlobal('HTMLIFrameElement', FakeFrame)
  const { tree, dispose } = createRoot((dispose) => ({
    tree: ExternalPlayerControls({
      sourceUrl: 'https://slides.example/deck',
      playerUrl: 'https://player.example/embed',
      number: { kind: 'query', page: 1 },
      originalUrl: 'https://slides.example/deck',
      openLabel: 'Open',
      fallbackLabel: 'Simple view',
      previousLabel: 'Previous',
      nextLabel: 'Next',
      requestedLabel: 'Page',
      ...props,
    }),
    dispose,
  }))
  const nodes = elements(tree)
  const footer = nodes.find((node) => node.tag === 'footer')
  if (!footer) throw new Error('Missing footer')
  footer.props.ref({ previousElementSibling: sibling })
  for (const mount of mounts) mount()
  const click = (id: string) =>
    nodes.find((node) => node.props.id === id)!.props.onClick()
  return { click, dispose, frame: sibling as FakeFrame }
}

test('Given a provider player, When the reader asks for the simple view, Then the frame loads the source and keeps focus', () => {
  const { click, dispose, frame } = mountControls({})
  try {
    expect(frame.addEventListener).toHaveBeenCalledWith(
      'touchstart',
      expect.any(Function),
      { passive: true },
    )
    click('simple')
    expect(frame.src).toBe('https://slides.example/deck')
    expect(frame.focus).toHaveBeenCalledOnce()
  } finally {
    dispose()
  }
  expect(frame.removeEventListener).toHaveBeenCalledWith(
    'touchstart',
    expect.any(Function),
  )
})

test.each([
  [
    'query',
    'https://slides.example/deck?slide=3',
    'https://slides.example/deck?slide=1',
  ],
  ['hash', 'https://slides.example/deck#3', 'https://slides.example/deck#1'],
  [
    'reveal',
    'https://slides.example/deck#/2',
    'https://slides.example/deck#/0',
  ],
] as const)(
  'Given a %s page number, When the reader moves forward and back, Then the frame requests each page by URL and stops at the first',
  (kind, third, first) => {
    const { click, dispose, frame } = mountControls({
      playerUrl: null,
      number: { kind, page: 2 },
    })
    try {
      click('next')
      expect(frame.src).toBe(third)
      click('previous')
      click('previous')
      expect(frame.src).toBe(first)
      click('previous')
      expect(frame.src).toBe(first)
    } finally {
      dispose()
    }
  },
)

test('Given the last requestable page, When the reader moves forward, Then no page beyond it is requested', () => {
  const { click, dispose, frame } = mountControls({
    playerUrl: null,
    number: { kind: 'query', page: 9999 },
  })
  try {
    click('next')
    expect(frame.src).toBe('https://player.example/embed')
  } finally {
    dispose()
  }
})

test('Given a deck without page numbers, When the reader presses a page button, Then the frame is left alone', () => {
  const { click, dispose, frame } = mountControls({
    playerUrl: null,
    number: null,
  })
  try {
    click('next')
    expect(frame.src).toBe('https://player.example/embed')
  } finally {
    dispose()
  }
})

test('Given no frame before the controls, When they hydrate, Then they stay inert and clean up without a frame', () => {
  const { dispose } = mountControls({}, { tagName: 'DIV' })
  expect(() => dispose()).not.toThrow()
})
