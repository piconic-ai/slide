import { watchReadingTranslation } from './reading-translation-client'
import { readingWindow } from './reading-window'
import {
  parseReadingTranslationPosition,
  READING_TRANSLATION_CLOSED_EVENT,
  READING_TRANSLATION_POSITION_EVENT,
} from './viewer-translation-events'

// The reading screen may have sent its first position before this component mounted.
function initialPosition(column: HTMLElement) {
  const boxes = column.querySelectorAll(':scope > .reading-page')
  const first = boxes[0]
  if (!first) return null
  const bounds = first.getBoundingClientRect()
  const input = {
    count: boxes.length,
    scrollTop: column.scrollTop,
    viewportHeight: column.clientHeight,
    stride:
      bounds.height + Number.parseFloat(getComputedStyle(first).marginBottom),
  }
  const range = readingWindow(input)
  if (!range) return null
  return {
    ...input,
    scrollTop: column.getBoundingClientRect().top - bounds.top,
    range,
  }
}

export function listenReadingTranslation(
  events: EventTarget,
  findColumn: () => HTMLElement | null,
  options: Parameters<typeof watchReadingTranslation>[1] & {
    allowsTranslation?: () => boolean
  },
  initiallyOpen: boolean,
) {
  let active: ReturnType<typeof watchReadingTranslation> | undefined
  const { allowsTranslation = () => true } = options

  function stop() {
    active?.stop()
    active = undefined
  }

  function onPosition(event: Event) {
    if (!allowsTranslation()) return stop()
    if (!(event instanceof CustomEvent)) return
    const position = parseReadingTranslationPosition(event.detail)
    if (!position) return
    if (!active) {
      const column = findColumn()
      if (!column) return
      active = watchReadingTranslation(column, options)
    }
    active.update(position)
  }

  function close() {
    active?.dispose()
    active = undefined
  }

  events.addEventListener(READING_TRANSLATION_POSITION_EVENT, onPosition)
  events.addEventListener(READING_TRANSLATION_CLOSED_EVENT, close)
  const column = initiallyOpen && allowsTranslation() && findColumn()
  if (column) {
    active = watchReadingTranslation(column, options)
    const position = initialPosition(column)
    if (position) active.update(position)
  }

  return {
    stop,
    dispose() {
      events.removeEventListener(READING_TRANSLATION_POSITION_EVENT, onPosition)
      events.removeEventListener(READING_TRANSLATION_CLOSED_EVENT, close)
      close()
    },
  }
}
