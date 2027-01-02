import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { mountCoverFallbacks } from './cover-fallback-client'

/** What an element says of itself: enough of one for the attributes it is given. */
class Marks {
  readonly given = new Map<string, string>()
  hasAttribute = (name: string) => this.given.has(name)
  setAttribute = (name: string, value: string) =>
    void this.given.set(name, value)
  removeAttribute = (name: string) => void this.given.delete(name)
}

class Holder extends Marks {
  box = { top: 100, bottom: 200, left: 0, right: 160 }
  /** How much of the sheet that waits for the cover can be seen: it breathes. */
  sheet = '0.6'
  getBoundingClientRect = () => this.box
}

class Cover {
  complete = true
  naturalWidth = 0
  hidden = false
  src = '/cover'
  marked = true
  parentElement = new Holder()
  /** Ends when the test says that the cover has come over the sheet. */
  arrived = Promise.withResolvers<void>()
  hasAttribute = (name: string) => name === 'data-cover' && this.marked
  srcset = ''
  getAttribute = (name: string) => (name === 'srcset' ? this.srcset : this.src)
  setAttribute(name: 'src' | 'srcset', value: string) {
    this[name] = value
  }
  decode = () => Promise.resolve()
  getAnimations = () => [{ finished: this.arrived.promise }]
}

let calm = false
beforeEach(() => {
  calm = false
  vi.stubGlobal('HTMLImageElement', Cover)
  vi.stubGlobal('getComputedStyle', (holder: Holder) => ({
    opacity: holder.sheet,
  }))
  vi.stubGlobal('matchMedia', () => ({ matches: calm }))
  vi.stubGlobal('innerWidth', 1280)
  vi.stubGlobal('innerHeight', 800)
})
afterEach(() => vi.unstubAllGlobals())

function documentWith(...covers: Cover[]) {
  const documentElement = new Marks()
  const doc = Object.assign(new EventTarget(), {
    documentElement,
    querySelectorAll: () => covers,
  })
  const send = (type: 'load' | 'error', image: Cover) => {
    const event = new Event(type)
    Object.defineProperty(event, 'target', { value: image })
    doc.dispatchEvent(event)
  }
  const mount = () => mountCoverFallbacks(doc as unknown as Document)
  return { documentElement, mount, send }
}

/** A cover on its way, in a face whose name is held for it. */
const waiting = (box = {}) => {
  const image = Object.assign(new Cover(), { complete: false })
  image.parentElement.setAttribute('data-hold-name', '')
  Object.assign(image.parentElement.box, box)
  return image
}
const come = (image: Cover) =>
  Object.assign(image, { complete: true, naturalWidth: 20 })
const settled = () => new Promise<void>((done) => setImmediate(done))

test('A document handles only its failed covers, preserves intentionally hidden images and stops on disposal', () => {
  const alreadyHidden = Object.assign(new Cover(), { hidden: true })
  const withoutSource = Object.assign(new Cover(), { src: '' })
  const pending = Object.assign(new Cover(), { complete: false })
  const { mount, send } = documentWith(alreadyHidden, withoutSource, pending)
  const stop = mount()
  expect(withoutSource.hidden).toBe(false)
  expect(pending.hidden).toBe(false)
  alreadyHidden.naturalWidth = 20
  send('load', alreadyHidden)
  expect(alreadyHidden.hidden).toBe(true)
  const unrelated = Object.assign(new Cover(), { marked: false })
  send('error', unrelated)
  expect(unrelated.hidden).toBe(false)
  pending.complete = true
  send('error', pending)
  expect(pending.hidden).toBe(true)
  stop()
  pending.naturalWidth = 20
  send('load', pending)
  expect(pending.hidden).toBe(true)
  const later = new Cover()
  send('error', later)
  expect(later.hidden).toBe(false)
})

test('F03-AC303: Given covers that are there or have failed before the script, When it starts, Then those there are shown as they are and the document says that the others are looked after', () => {
  const early = Object.assign(new Cover(), { naturalWidth: 20 })
  early.parentElement.setAttribute('data-hold-name', '')
  const failed = new Cover()
  const { documentElement, mount } = documentWith(early, failed)

  const stop = mount()

  expect(early.parentElement.hasAttribute('data-loaded')).toBe(true)
  expect(early.parentElement.hasAttribute('data-coming')).toBe(false)
  expect(failed.parentElement.hasAttribute('data-loaded')).toBe(false)
  expect(failed.hidden).toBe(true)
  expect(documentElement.hasAttribute('data-covers')).toBe(true)
  // A cover that comes later must not wait for a script that is gone.
  stop()
  expect(documentElement.hasAttribute('data-covers')).toBe(false)
})

test('F03-AC303: Given a slide whose sheet is waited at, When its cover has come, Then it comes over the sheet and then is there for good', async () => {
  const image = waiting()
  const { mount, send } = documentWith(image)
  const stop = mount()
  const face = image.parentElement

  send('load', come(image))
  await settled()
  expect(face.hasAttribute('data-coming')).toBe(true)
  expect(face.hasAttribute('data-loaded')).toBe(false)
  // The browser may tell of the same image again meanwhile.
  send('load', image)
  await settled()
  expect(face.hasAttribute('data-loaded')).toBe(false)

  image.arrived.resolve()
  await settled()
  expect(face.hasAttribute('data-coming')).toBe(false)
  expect(face.hasAttribute('data-loaded')).toBe(true)
  stop()
})

test('F50-AC303, F03-AC303: Given a cover that is there, When the original takes its place, Then it does not come over it again, even where the browser speaks of its sheet as if it were seen', async () => {
  const image = Object.assign(waiting(), { naturalWidth: 20, complete: true })
  const { mount, send } = documentWith(image)
  const stop = mount()
  const face = image.parentElement
  expect(face.hasAttribute('data-loaded')).toBe(true)
  // Safari does, of a sheet that is taken away once the cover is there.
  face.sheet = '1'
  send('load', image)
  await settled()
  expect(face.hasAttribute('data-coming')).toBe(false)
  stop()
})

test('F03-AC303: Given a slide that goes away while its cover comes, When the animation is dropped, Then its cover is there all the same', async () => {
  const image = waiting()
  const { mount, send } = documentWith(image)
  const stop = mount()
  send('load', come(image))
  await settled()
  image.arrived.reject(new Error('dropped'))
  await settled()
  expect(image.parentElement.hasAttribute('data-loaded')).toBe(true)
  stop()
})

test.each<[string, (image: Cover) => void]>([
  [
    'came before its sheet was seen',
    (image) => void (image.parentElement.sheet = '0'),
  ],
  [
    'is above the screen',
    (image) => void Object.assign(image.parentElement.box, { bottom: -1 }),
  ],
  [
    'is below the screen',
    (image) => void Object.assign(image.parentElement.box, { top: 800 }),
  ],
  ['is shown to who wants no motion', () => void (calm = true)],
  [
    'is a face and no slide',
    (image) => image.parentElement.removeAttribute('data-hold-name'),
  ],
])(
  'F03-AC303: Given a cover that %s, When it has come, Then it is shown at once, without coming over the sheet',
  async (_, arrange) => {
    const image = waiting()
    arrange(image)
    const { mount, send } = documentWith(image)
    const stop = mount()
    send('load', come(image))
    expect(image.parentElement.hasAttribute('data-loaded')).toBe(true)
    await settled()
    expect(image.parentElement.hasAttribute('data-coming')).toBe(false)
    stop()
  },
)

test('F50-AC300: Given a cover in the language of the reader, When it fails, Then the original takes its place, and that is not asked for again when it fails as well', () => {
  const image = new Cover()
  image.complete = false
  image.src = '/covers/small/480/ja/a.webp'
  image.srcset =
    '/covers/small/480/ja/a.webp 480w, /covers/small/960/ja/a.webp 960w'
  const { mount, send } = documentWith(image)
  const stop = mount()
  image.complete = true
  send('error', image)
  expect(image.hidden).toBe(false)
  expect(image.src).toBe('/covers/small/480/a.webp')
  expect(image.srcset).toBe(
    '/covers/small/480/a.webp 480w, /covers/small/960/a.webp 960w',
  )
  const written = vi.spyOn(image, 'setAttribute')
  send('error', image)
  expect(image.hidden).toBe(true)
  expect(written).not.toHaveBeenCalled()
  stop()
})

test('F50-AC300: Given a cover in the language of the reader that has failed before the script, When it starts, Then the original takes its place', () => {
  const image = new Cover()
  image.src = '/covers/en/a.jpg'
  const { mount, send } = documentWith(image)
  const stop = mount()
  expect(image.src).toBe('/covers/a.jpg')
  image.naturalWidth = 100
  send('load', image)
  expect(image.hidden).toBe(false)
  stop()
})
