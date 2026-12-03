export type ShareField = 'share-url' | 'viewer-page-url' | 'embed-code'

/** Each click owns its clipboard result; an earlier one cannot take the focus back. */
export function viewerClipboard(
  mark: (field: ShareField, done: boolean) => void,
  announce: (done: boolean) => void,
) {
  let generation = 0
  const timers = new Map<ShareField, ReturnType<typeof setTimeout>>()
  let announcement: ReturnType<typeof setTimeout> | undefined

  async function copy(field: ShareField, input: HTMLInputElement) {
    const current = ++generation
    const value = input.value
    const stillCurrent = () => current === generation && input.value === value
    try {
      await navigator.clipboard.writeText(value)
    } catch {
      if (stillCurrent()) {
        input.hidden = false
        input.focus()
        input.select()
      }
      return
    }
    if (!stillCurrent()) return
    clearTimeout(timers.get(field))
    mark(field, true)
    timers.set(
      field,
      setTimeout(() => {
        mark(field, false)
        timers.delete(field)
      }, 2000),
    )
    clearTimeout(announcement)
    announce(true)
    announcement = setTimeout(() => announce(false), 2000)
  }

  return {
    copy,
    reset() {
      ++generation
      clearTimeout(announcement)
      for (const [field, timer] of timers) {
        clearTimeout(timer)
        mark(field, false)
      }
      announce(false)
      timers.clear()
    },
  }
}
