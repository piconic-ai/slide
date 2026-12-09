import { parsePage } from '../share/path'
import type { ViewerNote } from './viewer-list'

export function notePages(notes: readonly ViewerNote[]): number[] {
  const pages = new Set<number>()
  for (const { page } of notes) {
    if (page !== null) pages.add(page)
  }
  return [...pages].sort((a, b) => a - b)
}

export function formatStickyPages(
  pages: readonly number[],
): string | undefined {
  return pages.length ? pages.join(',') : undefined
}

export function parseStickyPages(text: string | undefined): number[] {
  if (!text) return []
  const pages: number[] = []
  let previous = 0
  for (const token of text.split(',')) {
    const page = parsePage(token)
    if (page === null || String(page) !== token || page <= previous) return []
    pages.push(page)
    previous = page
  }
  return pages
}

export function hasNoteOn(
  pages: readonly number[],
  page: number | null,
): boolean {
  return page !== null && pages.includes(page)
}
