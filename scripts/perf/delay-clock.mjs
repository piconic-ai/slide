/** @param {number} ms */
export function realWait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function now() {
  return performance.now()
}
