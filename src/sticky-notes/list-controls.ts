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

export function bindListControls(
  {
    menuOpen,
    setMenuOpen,
    setSearching,
  }: {
    menuOpen(): boolean
    setMenuOpen(value: boolean): void
    setSearching(value: boolean): void
  },
  env: Pick<
    typeof globalThis,
    'document' | 'Node' | 'HTMLAnchorElement' | 'queueMicrotask'
  > = globalThis,
) {
  let input: HTMLInputElement | undefined
  let sort: HTMLButtonElement | undefined
  let menu: HTMLElement | undefined

  const controls = createListControls<EventTarget | null>({
    menuOpen,
    setMenuOpen,
    showSearch: () => setSearching(true),
    focusSearch: () => env.queueMicrotask(() => input?.focus()),
    focusChecked: () =>
      env.queueMicrotask(() =>
        menu?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus(),
      ),
    focusSort: () => sort?.focus(),
    insideSort: (target) =>
      target instanceof env.Node && Boolean(sort?.contains(target)),
    insideMenu: (target) =>
      target instanceof env.Node && Boolean(menu?.contains(target)),
    items: () => Array.from(menu?.querySelectorAll('a') ?? []),
    active: () => env.document.activeElement,
  })

  return {
    ...controls,
    /** Closes the menu on a press or focus outside it; returns the undo. */
    listenOutside() {
      const click = (event: MouseEvent) => controls.closeOutside(event.target)
      const focusOut = (event: FocusEvent) =>
        controls.closeOutside(event.relatedTarget)
      env.document.addEventListener('click', click)
      env.document.addEventListener('focusout', focusOut)
      return () => {
        env.document.removeEventListener('click', click)
        env.document.removeEventListener('focusout', focusOut)
      }
    },
    inputRef(element: HTMLInputElement) {
      input = element
    },
    sortRef(element: HTMLButtonElement) {
      sort = element
    },
    menuRef(element: HTMLElement) {
      menu = element
    },
    menuKey(event: KeyboardEvent) {
      controls.menuKey(
        event,
        event.target instanceof env.HTMLAnchorElement ? event.target : null,
      )
    },
  }
}
