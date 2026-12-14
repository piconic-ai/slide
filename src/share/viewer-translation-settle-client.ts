import { answerSettled } from '../sticky-notes/sticky-settle'
import { HOLD_ATTRIBUTE } from './viewer-translation-hold'
import {
  TRANSLATION_QUIET_MS,
  createTranslationGate,
} from './viewer-translation-settle'

/**
 * Tell the viewer's end card when the translation of the page on screen is
 * done (F50-AC45). The frame carries the hold mark while a translation is
 * awaited. Returns the unsubscribe.
 */
export function answerTranslationSettled(viewer: EventTarget, frame: Element) {
  const gate = createTranslationGate(
    frame.hasAttribute(HOLD_ATTRIBUTE),
    TRANSLATION_QUIET_MS,
    () => performance.now(),
    (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  )
  const watch = new MutationObserver(() =>
    gate.set(frame.hasAttribute(HOLD_ATTRIBUTE)),
  )
  watch.observe(frame, { attributes: true, attributeFilter: [HOLD_ATTRIBUTE] })
  const stop = answerSettled(viewer, gate.settled)
  return () => {
    stop()
    watch.disconnect()
    gate.dispose()
  }
}
