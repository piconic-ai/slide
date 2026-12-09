/** Arrow navigation wraps across the swatches and any additional actions. */
export function nextMenuIndex(key: string, index: number, count: number) {
  if (count <= 0) return null
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return index <= 0 ? count - 1 : index - 1
    case 'ArrowRight':
    case 'ArrowDown':
      return (index + 1) % count
    default:
      return null
  }
}
