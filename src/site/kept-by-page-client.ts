const MOST_PAGES = 50

/**
 * What this tab keeps of its pages under a name, by their marks (page-entries-client.ts),
 * the last of them last. What is read may be anything: a reader can write there too.
 */
export function keptByPage(name: string) {
  function read(): [unknown, unknown][] {
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(name) ?? '[]')
      return Array.isArray(kept) ? kept.map((one) => [one?.[0], one?.[1]]) : []
    } catch {
      return []
    }
  }
  const kept = new Map(read())
  return {
    of: (page: string | undefined) => kept.get(page),
    keep(page: string, value: unknown) {
      kept.delete(page)
      kept.set(page, value)
      try {
        const last = [...kept].slice(-MOST_PAGES)
        sessionStorage.setItem(name, JSON.stringify(last))
      } catch {
        // Kept for as long as the document stays, where nothing else may be.
      }
    },
  }
}
