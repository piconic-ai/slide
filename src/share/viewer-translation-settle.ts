/** How long the end card waits after a page's translation is on screen (F50-AC45). */
export const TRANSLATION_QUIET_MS = 3000

/**
 * Whether the translation of the page on screen is done, for the end card:
 * `settled()` resolves once no translation is awaited and none has finished
 * within `quietMs`, so that the card neither covers a page that is still
 * being translated nor comes the moment it is done. A page turn can await a
 * translation again while the card waits: `settled()` looks again.
 */
export function createTranslationGate(
  awaited: boolean,
  quietMs: number,
  now: () => number,
  sleep: (ms: number) => Promise<void>,
) {
  let held = awaited
  let doneAt = Number.NEGATIVE_INFINITY
  const released = new Set<() => void>()
  const wake = () => {
    for (const resolve of released) resolve()
    released.clear()
  }
  return {
    /** Hold, finish with quiet time, or clear the wait for an untranslated page. */
    set(value: boolean | 'clear') {
      if (value === 'clear') doneAt = Number.NEGATIVE_INFINITY
      else if (held && !value) doneAt = now()
      held = value === true
      if (!held) wake()
    },
    async settled(): Promise<void> {
      for (;;) {
        const rest = held ? Infinity : doneAt + quietMs - now()
        if (rest <= 0) return
        // A page with no translation can clear a previous page's quiet time.
        await new Promise<void>((resolve) => {
          released.add(resolve)
          if (held) return
          void sleep(rest).then(() => {
            released.delete(resolve)
            resolve()
          })
        })
      }
    },
    dispose: wake,
  }
}
