/**
 * Whether something is dragged over a place. The browser enters each part of
 * the place before it leaves the one it came from, so the place itself is left
 * once as many are left as were entered. Which part comes next is not asked:
 * Safari does not say.
 */
export function dragDepth(change: (over: boolean) => void) {
  let depth = 0
  return {
    enter() {
      depth += 1
      change(true)
    },
    leave() {
      depth = Math.max(0, depth - 1)
      if (depth === 0) change(false)
    },
    /** It is let go, or given up. */
    end() {
      depth = 0
      change(false)
    },
  }
}
