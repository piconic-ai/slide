/** Chooses another tab of the row with the arrows, or the first or the last (WAI-ARIA). */
export function tabKey(event: KeyboardEvent) {
  // With another key they are of the browser: Alt and an arrow go back.
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  const tab = event.currentTarget as HTMLElement
  const tabs = [
    ...(tab
      .closest('[role="tablist"]')
      ?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []),
  ]
  const at = tabs.indexOf(tab)
  const next = {
    ArrowRight: (at + 1) % tabs.length,
    ArrowLeft: (at + tabs.length - 1) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }[event.key]
  if (next === undefined || at < 0) return
  event.preventDefault()
  tabs[next]!.focus()
  tabs[next]!.click()
}
