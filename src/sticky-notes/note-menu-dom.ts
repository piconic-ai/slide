export function createNoteMenuDom(anchor: () => HTMLElement | undefined) {
  const menuElement = () => anchor()?.querySelector<HTMLElement>('.note-menu')
  function trigger() {
    return anchor()?.querySelector('button')
  }
  function items() {
    return Array.from(
      anchor()?.querySelectorAll<HTMLElement>(
        '[role="menu"] input:enabled, [role="menuitem"]',
      ) ?? [],
    )
  }
  return {
    trigger,
    items,
    contains: (target: EventTarget | null) =>
      !!anchor()?.contains(target as Node),
    defer: (callback: () => void) => queueMicrotask(callback),
    listen(hold: EventListener, outside: EventListener) {
      document.addEventListener('pointerdown', hold, true)
      document.addEventListener('click', outside, true)
      return () => {
        document.removeEventListener('pointerdown', hold, true)
        document.removeEventListener('click', outside, true)
      }
    },
    watchResize(update: () => void) {
      const observer = new ResizeObserver(update)
      const element = menuElement()
      if (element) observer.observe(element)
      window.addEventListener('resize', update)
      window.visualViewport?.addEventListener('resize', update)
      return () => {
        observer.disconnect()
        window.removeEventListener('resize', update)
        window.visualViewport?.removeEventListener('resize', update)
      }
    },
    menuVisible: () => !!menuElement()?.getClientRects().length,
    bounds() {
      const button = trigger()
      const element = menuElement()
      const card = anchor()?.closest('.note-card')
      if (!button || !element || !card) return
      const viewport = window.visualViewport
      const top = viewport?.offsetTop ?? 0
      const bottom = top + (viewport?.height ?? innerHeight)
      const frame = card.closest('.end-card')?.getBoundingClientRect()
      return {
        buttonBottom: button.getBoundingClientRect().bottom,
        menuHeight: element.getBoundingClientRect().height,
        viewportHeight: Math.min(bottom, frame?.bottom ?? bottom),
        cardTop:
          card.getBoundingClientRect().top - Math.max(top, frame?.top ?? top),
        gap: 8,
      }
    },
    writeClipboard: (text: string) => navigator.clipboard.writeText(text),
    schedule: (callback: () => void, delay: number) =>
      setTimeout(callback, delay),
    cancel: (timer: ReturnType<typeof setTimeout> | undefined) =>
      clearTimeout(timer),
  }
}

export function setNoteMenuLift(
  element: HTMLElement | null | undefined,
  px: number,
) {
  element?.style.setProperty('--note-lift', px + 'px')
}
