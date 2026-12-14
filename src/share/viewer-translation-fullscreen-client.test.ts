import { afterEach, expect, test, vi } from 'vitest'
import { observeFrameFullscreen } from './viewer-translation-fullscreen-client'

afterEach(() => vi.unstubAllGlobals())

function view(initial = false) {
  const attrs = new Set<string>()
  const classes = new Set<string>()
  const frame = { hasAttribute: (name: string) => attrs.has(name) }
  const root = { classList: { contains: (name: string) => classes.has(name) } }
  const doc = Object.assign(new EventTarget(), {
    documentElement: root,
    fullscreenElement: initial ? frame : null,
  })
  const changes = new EventTarget()
  vi.stubGlobal('document', doc)
  vi.stubGlobal(
    'MutationObserver',
    class {
      private listeners = new AbortController()
      private callback: () => void
      constructor(callback: () => void) {
        this.callback = callback
      }
      observe(target: object, options: MutationObserverInit) {
        for (const name of options.attributeFilter ?? []) {
          changes.addEventListener(
            (target === frame ? 'frame:' : 'root:') + name,
            this.callback,
            {
              signal: this.listeners.signal,
            },
          )
        }
      }
      disconnect() {
        this.listeners.abort()
      }
    },
  )
  const onChange = vi.fn()
  const controls = observeFrameFullscreen(
    frame as unknown as HTMLIFrameElement,
    onChange,
  )
  return {
    ...controls,
    onChange,
    native(active: boolean) {
      doc.fullscreenElement = active ? frame : null
      doc.dispatchEvent(new Event('fullscreenchange'))
    },
    attribute(name: string, active: boolean) {
      if (active) attrs.add(name)
      else attrs.delete(name)
      changes.dispatchEvent(new Event('frame:' + name))
    },
    className(name: string, active: boolean) {
      if (active) classes.add(name)
      else classes.delete(name)
      changes.dispatchEvent(new Event('root:class'))
    },
  }
}

test.each([false, true])(
  'F50-AC40: Given native fullscreen is %s, When toggled, Then the new state is reported once',
  (initial) => {
    const v = view(initial)
    expect(v.fullscreen()).toBe(initial)
    v.native(!initial)
    v.native(!initial)
    expect(v.fullscreen()).toBe(!initial)
    expect(v.onChange.mock.calls).toEqual([[!initial]])
  },
)

test('F50-AC40: Given a windowed frame, When unrelated attributes and classes change, Then nothing is reported', () => {
  const v = view()
  v.attribute('hidden', true)
  v.className('other', true)
  expect(v.onChange).not.toHaveBeenCalled()
})

test('F50-AC40: Given a windowed frame, When pseudo and reading fullscreen open and close, Then each transition is reported', () => {
  const v = view()
  v.attribute('data-pseudo-fullscreen', true)
  v.attribute('data-pseudo-fullscreen', false)
  v.className('reading-fullscreen', true)
  v.className('reading-fullscreen', false)
  expect(v.onChange.mock.calls).toEqual([[true], [false], [true], [false]])
})

test('F50-AC40: Given a disposed observer, When fullscreen changes, Then nothing is reported', () => {
  const v = view()
  v.dispose()
  v.attribute('data-pseudo-fullscreen', true)
  v.className('reading-fullscreen', true)
  v.native(true)
  expect(v.onChange).not.toHaveBeenCalled()
})
