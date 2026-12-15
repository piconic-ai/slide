import type { Lang } from '../site/i18n'
import { worthAsking } from '../translations/source-language'

/** Set on the deck frame while its slides stay dark until a translation shows (F50-AC33). */
export const HOLD_ATTRIBUTE = 'data-translation-hold'
export const HOLD_STARTED = 'data-reading-hold-started'
/** Set on the deck frame once a translation has shown: later pages appear at once, with no fade. */
export const TURNED_ATTRIBUTE = 'data-translation-turned'
/** The animation that lets go of the darkness by itself, even when no script runs. */
export const HOLD_ANIMATION = 'translation-hold-release'

/**
 * The mark of the deck frame: set while a translation is expected, left out
 * otherwise. The title tells what the slides are written in: Japanese for a
 * reader in English, Latin letters only for a reader in Japanese.
 */
export function holdMark(
  translation: object | null,
  title: string,
  reader: Lang,
): '' | undefined {
  return translation !== null && worthAsking([title], reader) ? '' : undefined
}

/**
 * Whether the slides stay hidden until a translation is on screen, so that a
 * reader who asked for English never sees the Japanese first. The server
 * marks the frame held when it expects a translation. A page turn holds the
 * slides again as long as translations keep coming. An outcome without a
 * translation lets go and stops holding, until a translation arrives again.
 */
export function createHold(initial: boolean, onHold: (held: boolean) => void) {
  let held = initial
  let expecting = initial
  const set = (value: boolean) => {
    if (held === value) return
    held = value
    onHold(value)
  }
  return {
    /** A page is asked for and has no translation yet. */
    waiting() {
      if (expecting) set(true)
    },
    /** The translation is on screen. */
    translated() {
      expecting = true
      set(false)
    },
    /** The service cannot translate, or the reader chose the original: expect nothing more. */
    released() {
      expecting = false
      set(false)
    },
    /**
     * Show the slides now, and still expect a translation for the next page:
     * this page has nothing to translate, a pause, or the time ran out.
     */
    letGo() {
      set(false)
    },
  }
}
