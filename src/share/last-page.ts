export function isLastPage(page: number | null, total: number | null): boolean {
  return (
    total !== null && total >= 1 && Number.isInteger(total) && page === total
  )
}
