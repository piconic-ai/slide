interface KeyPress {
  key: string
  preventDefault(): void
}

export function createListControls<Target>(view: {
  menuOpen(): boolean
  setMenuOpen(open: boolean): void
  showSearch(): void
  focusSearch(): void
  focusChecked(): void
  focusSort(): void
  insideSort(target: Target): boolean
  insideMenu(target: Target): boolean
  items(): { focus(): void }[]
  active(): unknown
}) {
  function openMenu() {
    view.setMenuOpen(true)
    view.focusChecked()
  }
  return {
    openSearch() {
      view.setMenuOpen(false)
      view.showSearch()
      view.focusSearch()
    },
    toggleMenu() {
      if (view.menuOpen()) view.setMenuOpen(false)
      else openMenu()
    },
    closeOutside(target: Target) {
      if (!view.insideSort(target) && !view.insideMenu(target))
        view.setMenuOpen(false)
    },
    sortKey(event: KeyPress) {
      if (['ArrowDown', 'Enter', ' '].includes(event.key)) {
        event.preventDefault()
        openMenu()
      }
    },
    menuKey(event: KeyPress, link: { click(): void } | null) {
      const { key } = event
      if (key === 'Escape') {
        event.preventDefault()
        view.focusSort()
        view.setMenuOpen(false)
      } else if (key === ' ' && link) {
        event.preventDefault()
        link.click()
      } else if (['Home', 'End', 'ArrowDown', 'ArrowUp'].includes(key)) {
        event.preventDefault()
        const items = view.items()
        const index = items.findIndex((item) => item === view.active())
        const step = key === 'ArrowDown' ? 1 : -1
        const next =
          key === 'Home'
            ? 0
            : key === 'End'
              ? items.length - 1
              : (index + step + items.length) % items.length
        items[next]?.focus()
      }
    },
  }
}
