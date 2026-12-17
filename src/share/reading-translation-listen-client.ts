import { measureReadingPosition } from './reading-scroll-client'
import { watchReadingTranslation } from './reading-translation-client'
import {
  parseReadingTranslationPosition,
  READING_TRANSLATION_CLOSED_EVENT,
  READING_TRANSLATION_POSITION_EVENT,
} from './viewer-translation-events'

// The reading screen may have sent its first position before this component mounted.
function initialPosition(column: HTMLElement) {
  const boxes = column.querySelectorAll(':scope > .reading-page')
  const first = boxes[0]
  return first ? measureReadingPosition(column, first, boxes.length) : null
}

export function listenReadingTranslation(
  events: EventTarget,
  findColumn: () => HTMLElement | null,
  options: Parameters<typeof watchReadingTranslation>[1] & {
    allowsTranslation?: () => boolean
    onClosed?: () => void
  },
  initiallyOpen: boolean,
) {
  let active: ReturnType<typeof watchReadingTranslation> | undefined
  const { allowsTranslation = () => true } = options

  function watch(column: HTMLElement, hold = false) {
    const measure = () => initialPosition(column)
    return watchReadingTranslation(column, { ...options, measure }, hold)
  }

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
      active = watch(column)
    }
    active.update(position)
  }

  function close() {
    active?.dispose()
    active = undefined
  }

  function onClosed() {
    close()
    options.onClosed?.()
  }

  function resume(holdLoaded: boolean) {
    if (active || !allowsTranslation()) return
    const column = findColumn()
    if (!column) return
    active = watch(column, holdLoaded)
    const position = initialPosition(column)
    if (position) active.update(position)
  }

  events.addEventListener(READING_TRANSLATION_POSITION_EVENT, onPosition)
  events.addEventListener(READING_TRANSLATION_CLOSED_EVENT, onClosed)
  if (initiallyOpen) resume(false)

  return {
    stop,
    resume,
    dispose() {
      events.removeEventListener(READING_TRANSLATION_POSITION_EVENT, onPosition)
      events.removeEventListener(READING_TRANSLATION_CLOSED_EVENT, onClosed)
      close()
    },
  }
}
