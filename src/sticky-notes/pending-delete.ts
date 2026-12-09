export type DeleteResult = 'deleted' | 'gone' | 'failed'

export type PendingEntry = {
  readonly id: string
  readonly page: number | null
  restore(): void
}

type CommitOptions = { keepalive?: boolean }

type Dependencies<Timer> = {
  delayMs: number
  schedule(run: () => void, delayMs: number): Timer
  cancel(timer: Timer): void
  commit(id: string, options?: CommitOptions): Promise<DeleteResult>
  onFailure(entry: PendingEntry): void
}

type Deletion<Timer> =
  | { kind: 'waiting'; entry: PendingEntry; timer: Timer }
  | { kind: 'committing'; entry: PendingEntry; result: Promise<DeleteResult> }

export function createPendingDeletes<Timer>(deps: Dependencies<Timer>) {
  const deletions = new Map<string, Deletion<Timer>>()
  const listeners = new Set<(committedId?: string) => void>()
  function notify(committedId?: string) {
    for (const listener of listeners) listener(committedId)
  }

  async function send(
    id: string,
    options?: CommitOptions,
  ): Promise<DeleteResult> {
    try {
      return await deps.commit(id, options)
    } catch {
      return 'failed'
    }
  }

  async function finish(entry: PendingEntry, options?: CommitOptions) {
    const result = await send(entry.id, options)
    deletions.delete(entry.id)
    if (result === 'failed') {
      entry.restore()
      deps.onFailure(entry)
    }
    notify(result === 'failed' ? undefined : entry.id)
    return result
  }

  function commitNow(
    id: string,
    options?: CommitOptions,
  ): Promise<DeleteResult | undefined> {
    const current = deletions.get(id)
    if (!current) return Promise.resolve(undefined)
    if (current.kind === 'committing') return current.result
    deps.cancel(current.timer)
    const result = finish(current.entry, options)
    deletions.set(id, { kind: 'committing', entry: current.entry, result })
    notify()
    return result
  }

  return {
    remove(entry: PendingEntry) {
      if (deletions.has(entry.id)) return
      const timer = deps.schedule(() => {
        void commitNow(entry.id)
      }, deps.delayMs)
      deletions.set(entry.id, { kind: 'waiting', entry, timer })
      notify()
    },
    undo(id: string) {
      const current = deletions.get(id)
      if (current?.kind !== 'waiting') return
      deps.cancel(current.timer)
      deletions.delete(id)
      current.entry.restore()
      notify()
    },
    commitNow,
    commitAll(options?: CommitOptions) {
      return Promise.all(
        [...deletions.keys()].map((id) => commitNow(id, options)),
      )
    },
    isPending(id: string) {
      return deletions.has(id)
    },
    pendingOnPage(page: number | null = null) {
      for (const { entry } of deletions.values()) {
        if (entry.page === page) return entry
      }
    },
    // Oldest first. Only entries that can still be undone belong in the toast.
    getPending(): PendingEntry[] {
      return Array.from(deletions.values()).flatMap((state) =>
        state.kind === 'waiting' ? [state.entry] : [],
      )
    },
    subscribe(listener: (committedId?: string) => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export type ViewerDeletes = Pick<
  ReturnType<typeof createPendingDeletes>,
  'remove' | 'pendingOnPage' | 'commitNow'
>
