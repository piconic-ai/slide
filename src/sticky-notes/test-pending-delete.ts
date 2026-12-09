import { vi } from 'vitest'
import { createPendingDeletes, type DeleteResult } from './pending-delete'
export function deleteFixture() {
  const commit = vi
    .fn<(id: string) => Promise<DeleteResult>>()
    .mockResolvedValue('deleted')
  const store = createPendingDeletes({
    delayMs: 5000,
    schedule: () => 1,
    cancel: vi.fn(),
    onFailure: vi.fn(),
    commit,
  })
  return { store, commit }
}
