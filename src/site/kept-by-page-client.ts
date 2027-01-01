const MOST_PAGES = 50

/**
 * What this tab keeps of its pages under a name, by their marks (page-entries-client.ts),
 * the last of them last. What is read may be anything: a reader can write there too.
 */
export function keptByPage(name: string) {
  function read(): Map<unknown, unknown> {
    try {
      const kept: unknown = JSON.parse(sessionStorage.getItem(name) ?? '[]')
      const pages = Array.isArray(kept) ? kept : []
      return new Map(pages.map((one) => [one?.[0], one?.[1]]))
    } catch {
      return new Map()
    }
  }
  /** What this document kept itself, for where nothing else may be kept. */
  const own = new Map<unknown, unknown>()
  return {
    of: (page: string | undefined) => read().get(page) ?? own.get(page),
    // Read anew before it is written: the browser may have kept this page while the
    // reader went on to others, which wrote of theirs.
    keep(page: string, value: unknown) {
      own.set(page, value)
      const kept = read()
      kept.delete(page)
      kept.set(page, value)
      try {
        const last = [...kept].slice(-MOST_PAGES)
        sessionStorage.setItem(name, JSON.stringify(last))
      } catch {
        // It has its own.
      }
    },
  }
}
