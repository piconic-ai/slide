/** Centre the active link inside its scrollable strip without scrolling the document. */
export function revealProfileTab(row: HTMLElement) {
  const open = row.querySelector('[aria-current="page"]')
  if (!open || row.scrollWidth <= row.clientWidth) return
  const rowBox = row.getBoundingClientRect()
  const openBox = open.getBoundingClientRect()
  row.scrollLeft +=
    openBox.left - rowBox.left - (rowBox.width - openBox.width) / 2
}
