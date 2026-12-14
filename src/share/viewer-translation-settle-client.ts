import { answerSettled } from '../sticky-notes/sticky-settle'
import {
  TRANSLATION_QUIET_MS,
  createTranslationGate,
} from './viewer-translation-settle'

/**
 * Tell the viewer's end card when the translation of the page on screen is
 * done (F50-AC45). The caller says whether a translation is awaited: at
 * first from the server's hold mark, then at every change of the wait that
 * the translation client reports. The hold mark itself is not used: it goes
 * after a few seconds even while the answer is still on its way.
 */
export function answerTranslationSettled(
  viewer: EventTarget,
  awaited: boolean,
) {
  const gate = createTranslationGate(
    awaited,
    TRANSLATION_QUIET_MS,
    () => performance.now(),
    (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  )
  const stop = answerSettled(viewer, gate.settled)
  return {
    set: gate.set,
    stop() {
      stop()
      gate.dispose()
    },
  }
}
