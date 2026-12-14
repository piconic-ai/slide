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
  let released: (() => void)[] = []
  const wake = () => {
    const waiting = released
    released = []
    for (const resolve of waiting) resolve()
  }
  return {
    /** The frame now awaits a translation (true) or no longer does (false). */
    set(value: boolean) {
      if (held && !value) doneAt = now()
      held = value
      if (!value) wake()
    },
    async settled(): Promise<void> {
      for (;;) {
        if (held) {
          await new Promise<void>((resolve) => released.push(resolve))
          continue
        }
        const rest = doneAt + quietMs - now()
        if (rest <= 0) return
        await sleep(rest)
      }
    },
    dispose: wake,
  }
}
