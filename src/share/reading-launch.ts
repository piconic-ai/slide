export function createReadingLaunchQueue<T extends object | string>() {
  const waiting = new Set<T>()
  const launched = new Set<T>()
  let active: T | undefined
  return {
    enqueue(id: T) {
      if (id !== active && !launched.has(id)) waiting.add(id)
    },
    next() {
      if (active !== undefined) return
      active = waiting.values().next().value
      if (active !== undefined) waiting.delete(active)
      return active
    },
    done(id: T) {
      if (active !== id) return
      launched.add(id)
      active = undefined
    },
    fail(id: T) {
      if (active === id) active = undefined
    },
    forget(id: T) {
      waiting.delete(id)
      launched.delete(id)
      if (active === id) active = undefined
    },
  }
}
