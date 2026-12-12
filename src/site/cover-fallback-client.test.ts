import { afterEach, expect, test, vi } from 'vitest'
import { mountCoverFallbacks } from './cover-fallback-client'

class Cover {
  complete = true
  naturalWidth = 0
  hidden = false
  src = '/cover'
  marked = true
  hasAttribute = (name: string) => name === 'data-cover' && this.marked
  getAttribute = () => this.src
}

afterEach(() => vi.unstubAllGlobals())

test('A document handles only its failed covers, preserves intentionally hidden images and stops on disposal', () => {
  vi.stubGlobal('HTMLImageElement', Cover)
  const alreadyHidden = Object.assign(new Cover(), { hidden: true })
  const withoutSource = Object.assign(new Cover(), { src: '' })
  const pending = Object.assign(new Cover(), { complete: false })
  const doc = Object.assign(new EventTarget(), {
    querySelectorAll: () => [alreadyHidden, withoutSource, pending],
  })
  const send = (type: string, image: Cover) => {
    const event = new Event(type)
    Object.defineProperty(event, 'target', { value: image })
    doc.dispatchEvent(event)
  }
  const stop = mountCoverFallbacks(doc as unknown as Document)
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

test('F03-AC219: Given covers that load, When the document mounts or an image loads later, Then each loaded cover marks its parent and a failed one does not', () => {
  vi.stubGlobal('HTMLImageElement', Cover)
  const marks = (image: Cover) => {
    const parent = { attrs: [] as string[][] }
    Object.assign(image, {
      parentElement: {
        setAttribute: (...args: string[]) => parent.attrs.push(args),
      },
    })
    return parent.attrs
  }
  const early = Object.assign(new Cover(), { naturalWidth: 20 })
  const failedAtMount = new Cover()
  const late = Object.assign(new Cover(), { complete: false })
  const earlyMarks = marks(early)
  const failedMarks = marks(failedAtMount)
  const lateMarks = marks(late)
  const doc = Object.assign(new EventTarget(), {
    querySelectorAll: () => [early, failedAtMount, late],
  })
  const send = (type: string, image: Cover) => {
    const event = new Event(type)
    Object.defineProperty(event, 'target', { value: image })
    doc.dispatchEvent(event)
  }
  const stop = mountCoverFallbacks(doc as unknown as Document)
  expect(earlyMarks).toEqual([['data-loaded', '']])
  expect(failedMarks).toEqual([])
  expect(lateMarks).toEqual([])
  late.complete = true
  late.naturalWidth = 20
  send('load', late)
  expect(lateMarks).toEqual([['data-loaded', '']])
  failedAtMount.naturalWidth = 0
  send('load', failedAtMount)
  expect(failedMarks).toEqual([])
  stop()
})
