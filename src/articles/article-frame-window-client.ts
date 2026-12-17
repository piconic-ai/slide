import { ARTICLE_FRAME_WAIT_MS } from './article-frame-translation'
import { articleFrameWindow, type Box } from './article-frame-window'

type Stop = () => void
type FramePorts = {
  boxes: readonly HTMLElement[]
  create(slot: number): HTMLIFrameElement | null
}
type Active =
  | {
      phase: 'loading'
      generation: number
      frame: HTMLIFrameElement
      cancel: Stop
    }
  | { phase: 'loaded'; frame: HTMLIFrameElement }
  | { phase: 'failed' }

export function watchArticleFrameWindow(
  article: HTMLElement,
  ports: FramePorts,
): Stop {
  if (!article.ownerDocument.defaultView || !ports.boxes.length) return () => {}
  const active = new Map<number, Active>()
  let generation = 0
  let draw: number | undefined
  let stopped = false

  function schedule() {
    if (!stopped && draw === undefined)
      draw = window.requestAnimationFrame(measure)
  }

  function remove(slot: number) {
    const entry = active.get(slot)
    active.delete(slot)
    if (entry?.phase === 'loading') entry.cancel()
    if (entry?.phase === 'failed')
      delete ports.boxes[slot].dataset?.articleFrameFailed
    else entry?.frame.remove()
  }

  function settle(slot: number, visit: number, failed = false) {
    const entry = active.get(slot)
    if (entry?.phase !== 'loading' || entry.generation !== visit) return
    entry.cancel()
    if (failed) {
      active.set(slot, { phase: 'failed' })
      // The translation watcher sees the failure with the removal mutation.
      const { dataset } = ports.boxes[slot]
      if (dataset) dataset.articleFrameFailed = ''
      entry.frame.remove()
    } else {
      // Load only frees capacity. The translation watcher verifies the page.
      active.set(slot, { phase: 'loaded', frame: entry.frame })
    }
    schedule()
  }

  function start(slot: number) {
    const id = ++generation
    const frame = ports.create(slot)
    if (!frame) {
      active.set(slot, { phase: 'failed' })
      schedule()
      return
    }
    const load = () => settle(slot, id)
    const fail = () => settle(slot, id, true)
    const timer = setTimeout(fail, ARTICLE_FRAME_WAIT_MS)
    frame.addEventListener('load', load)
    frame.addEventListener('error', fail)
    const cancel = () => {
      clearTimeout(timer)
      frame.removeEventListener('load', load)
      frame.removeEventListener('error', fail)
    }
    active.set(slot, { phase: 'loading', generation: id, frame, cancel })
  }

  function measure() {
    draw = undefined
    if (stopped) return
    const boxes = ports.boxes.map((box, slot): Box => {
      const { top, bottom } = box.getBoundingClientRect()
      return { slot, top, bottom, phase: active.get(slot)?.phase ?? 'idle' }
    })
    const plan = articleFrameWindow(boxes, window.innerHeight)
    plan.remove.forEach(remove)
    plan.start.forEach(start)
  }

  const resize = new ResizeObserver(schedule)
  resize.observe(article)
  resize.observe(article.ownerDocument.body)
  ports.boxes.forEach((box) => resize.observe(box))

  // A sibling can shift the article without resizing it or the document.
  let positions: IntersectionObserver
  function watchPositions() {
    positions?.disconnect()
    positions = new IntersectionObserver(schedule, {
      rootMargin: `${window.innerHeight}px 0px`,
    })
    ports.boxes.forEach((box) => positions.observe(box))
    schedule()
  }
  window.addEventListener('scroll', schedule, true)
  window.addEventListener('resize', watchPositions)
  watchPositions()
  return () => {
    stopped = true
    window.removeEventListener('scroll', schedule, true)
    window.removeEventListener('resize', watchPositions)
    resize.disconnect()
    positions.disconnect()
    if (draw !== undefined) window.cancelAnimationFrame(draw)
    for (const slot of active.keys()) remove(slot)
  }
}
