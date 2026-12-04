import { createRoot } from '@barefootjs/client'
import { isValidElement, type JSXNode } from 'hono/jsx'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { ArticlePageNavigation } from './ArticlePageNavigation'
import { ViewerDeckFrame } from './ViewerDeckFrame'
import { ViewerFullscreen } from './ViewerFullscreen'
import { ViewerOffline } from './ViewerOffline'

// Hydration assigns refs before mount callbacks run; replay that order here.
const { mounts, helpers } = vi.hoisted(() => ({
  mounts: [] as Array<() => void>,
  helpers: {
    watchViewerDeck: vi.fn(),
    trackViewerPage: vi.fn(),
    listenForArticlePages: vi.fn(),
    viewerFullscreen: vi.fn(),
    startViewer: vi.fn(),
  },
}))
vi.mock('@barefootjs/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@barefootjs/client')>()),
  onMount: (fn: () => void) => {
    mounts.push(fn)
  },
}))
vi.mock('../src/share/viewer-deck-frame-client', () => ({
  watchViewerDeck: helpers.watchViewerDeck,
}))
vi.mock('../src/share/viewer-page-location-client', () => ({
  trackViewerPage: helpers.trackViewerPage,
}))
vi.mock('../src/articles/article-page-navigation-client', () => ({
  listenForArticlePages: helpers.listenForArticlePages,
}))
vi.mock('../src/share/viewer-fullscreen-client', () => ({
  viewerFullscreen: helpers.viewerFullscreen,
}))
vi.mock('/offline-client.js', () => ({ startViewer: helpers.startViewer }))

afterEach(() => {
  mounts.length = 0
  for (const helper of Object.values(helpers)) helper.mockReset()
})

function elements(node: unknown): JSXNode[] {
  if (Array.isArray(node)) return node.flatMap(elements)
  if (!isValidElement(node)) return []
  return [node, ...elements(node.children)]
}

function render<T>(component: () => T) {
  return createRoot((dispose) => ({ nodes: elements(component()), dispose }))
}

const frame = { id: 'deck' }
const anchorIn = (container: unknown) => ({
  closest: () => container,
})

describe('ViewerDeckFrame', () => {
  const viewer = { id: 'viewer' }
  const anchorOn = (stage: unknown, container: unknown) => ({
    closest: (selector: string) => (selector === '.stage' ? stage : container),
  })

  test('Given the deck frame on the stage of a viewer, When the anchor attaches, Then the frame and its page are watched until the viewer is removed', () => {
    const stopFrame = vi.fn()
    const stopPage = vi.fn()
    helpers.watchViewerDeck.mockReturnValue(stopFrame)
    helpers.trackViewerPage.mockReturnValue(stopPage)
    const { nodes, dispose } = render(() => ViewerDeckFrame())
    nodes[0]!.props.ref(anchorOn({ querySelector: () => frame }, viewer))
    expect(helpers.watchViewerDeck).toHaveBeenCalledWith(frame)
    expect(helpers.trackViewerPage).toHaveBeenCalledWith(viewer, frame)
    dispose()
    expect(stopFrame).toHaveBeenCalledOnce()
    expect(stopPage).toHaveBeenCalledOnce()
  })

  test('Given no stage, When the anchor attaches, Then nothing is watched', () => {
    const { nodes, dispose } = render(() => ViewerDeckFrame())
    nodes[0]!.props.ref(anchorOn(null, viewer))
    dispose()
    expect(helpers.watchViewerDeck).not.toHaveBeenCalled()
    expect(helpers.trackViewerPage).not.toHaveBeenCalled()
  })

  test('Given a stage outside a viewer, When the anchor attaches, Then nothing is watched', () => {
    const { nodes, dispose } = render(() => ViewerDeckFrame())
    nodes[0]!.props.ref(anchorOn({ querySelector: () => frame }, null))
    dispose()
    expect(helpers.watchViewerDeck).not.toHaveBeenCalled()
    expect(helpers.trackViewerPage).not.toHaveBeenCalled()
  })
})

describe('ArticlePageNavigation', () => {
  test('Given an article beside the deck frame, When the anchor attaches, Then its page links are followed until the viewer is removed', () => {
    const stop = vi.fn()
    helpers.listenForArticlePages.mockReturnValue(stop)
    const article = {
      closest: () => ({ querySelector: () => frame }),
    }
    const { nodes, dispose } = render(() => ArticlePageNavigation())
    nodes[0]!.props.ref(anchorIn(article))
    expect(helpers.listenForArticlePages).toHaveBeenCalledWith(article, frame)
    dispose()
    expect(stop).toHaveBeenCalledOnce()
  })

  test('Given an article without a deck frame, When the anchor attaches, Then its links stay ordinary', () => {
    const article = { closest: () => null }
    const { nodes, dispose } = render(() => ArticlePageNavigation())
    nodes[0]!.props.ref(anchorIn(article))
    dispose()
    expect(helpers.listenForArticlePages).not.toHaveBeenCalled()
  })
})

describe('ViewerFullscreen', () => {
  test('Given a matching frame, When the button is pressed, Then full screen opens and is released with the viewer', () => {
    const controls = { open: vi.fn(), dispose: vi.fn() }
    helpers.viewerFullscreen.mockReturnValue(controls)
    const { nodes, dispose } = render(() => ViewerFullscreen({ label: 'Full' }))
    const button = { id: 'fullscreen' }
    nodes[0]!.props.ref(button)
    for (const mount of mounts) mount()
    nodes[0]!.props.onClick()
    expect(helpers.viewerFullscreen).toHaveBeenCalledWith(button)
    expect(controls.open).toHaveBeenCalledOnce()
    dispose()
    expect(controls.dispose).toHaveBeenCalledOnce()
  })

  test('Given no matching frame, When the button is pressed, Then nothing opens', () => {
    const { nodes, dispose } = render(() => ViewerFullscreen({ label: 'Full' }))
    nodes[0]!.props.ref({})
    for (const mount of mounts) mount()
    expect(() => nodes[0]!.props.onClick()).not.toThrow()
    dispose()
  })
})

describe('ViewerOffline', () => {
  const marker = (stage: unknown, isConnected = true) => ({
    isConnected,
    closest: () => stage,
  })

  test('Given a public stage, When the offline client loads, Then it starts on that stage and stops with the viewer', async () => {
    const stop = vi.fn()
    helpers.startViewer.mockReturnValue(stop)
    const stage = { className: 'stage' }
    const { nodes, dispose } = render(() => ViewerOffline())
    nodes[0]!.props.ref(marker(stage))
    for (const mount of mounts) mount()
    await vi.waitFor(() => expect(helpers.startViewer).toHaveBeenCalled())
    expect(helpers.startViewer).toHaveBeenCalledWith(stage)
    dispose()
    expect(stop).toHaveBeenCalledOnce()
  })

  test('Given a viewer removed while the client loads, When it arrives, Then it does not start', async () => {
    const { nodes, dispose } = render(() => ViewerOffline())
    nodes[0]!.props.ref(marker({ className: 'stage' }))
    for (const mount of mounts) mount()
    dispose()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(helpers.startViewer).not.toHaveBeenCalled()
  })

  test('Given no stage, When the marker mounts, Then the client is not loaded', async () => {
    const { nodes, dispose } = render(() => ViewerOffline())
    nodes[0]!.props.ref(marker(null))
    for (const mount of mounts) mount()
    await new Promise((resolve) => setTimeout(resolve, 0))
    dispose()
    expect(helpers.startViewer).not.toHaveBeenCalled()
  })
})
