/** Only the first approach in a visit or after a visibility change can load the lists. */
export function viewerListVisibility() {
  let near = false
  let active = true
  let started = false
  let generation = 0

  const invalidate = () => {
    generation++
    started = false
  }
  return {
    generation: () => generation,
    approach(intersecting: boolean) {
      near = intersecting
    },
    async read<T>(load: () => Promise<T>, display: (value: T) => void) {
      if (!active || !near || started) return
      started = true
      const requested = generation
      try {
        const value = await load()
        if (active && requested === generation) display(value)
      } catch {
        // Failure of optional lists must leave the article readable.
      }
    },
    invalidate,
    leave() {
      active = false
      invalidate()
    },
    restore() {
      active = true
    },
  }
}
