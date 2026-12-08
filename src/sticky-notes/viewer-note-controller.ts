import { cardSaveEvent, freshCard, type Memo, type SavedMemo } from './end-card'
import type { writeCardMemo } from './end-card-client'

type Feedback = '' | 'savedShort' | 'tooLong' | 'forbidden' | 'gone' | 'error'

export function createViewerNoteSession<Timer>(
  page: number | null,
  deps: {
    schedule(callback: () => void, delay: number): Timer
    cancel(timer: Timer | undefined): void
    write(
      action: Parameters<typeof writeCardMemo>[1],
    ): ReturnType<typeof writeCardMemo>
    feedback(value: Feedback): void
    saved(): void
    login(): void
  },
  existing: SavedMemo | null = null,
) {
  let state = freshCard(page, existing)
  let timer: Timer | undefined
  let flushing: Promise<void> = Promise.resolve()
  type Step = ReturnType<typeof cardSaveEvent>
  type Result = Awaited<ReturnType<typeof writeCardMemo>>
  function refused(result: Exclude<Result, { kind: 'saved' }>) {
    state = cardSaveEvent(state, {
      kind: result.kind === 'gone' ? 'gone' : 'failed',
    }).state
    if (result.kind === 'login') deps.login()
    else deps.feedback(result.kind === 'failed' ? 'error' : result.kind)
  }
  /** Sends the step's write, if any, and returns the step that follows it. */
  async function send(step: Step): Promise<Step | null> {
    state = step.state
    const { action } = step
    if (action.kind === 'error') deps.feedback('tooLong')
    if (action.kind !== 'create' && action.kind !== 'update') return null
    const sent = state.draft
    const result = await deps.write(action)
    if (result.kind !== 'saved') {
      refused(result)
      return null
    }
    const next = cardSaveEvent(state, {
      kind: 'saved',
      value: { ...sent, id: result.id },
    })
    deps.saved()
    if (next.action.kind === 'none') deps.feedback('savedShort')
    return next
  }
  async function drain() {
    let step: Step | null = cardSaveEvent(state, { kind: 'flush' })
    while (step) step = await send(step)
  }
  function flush() {
    deps.cancel(timer)
    // A flush while a write is in flight only waits; the running one continues.
    const run = drain()
    flushing = Promise.all([flushing, run]).then(() => {})
    return run
  }
  function edit(draft: Memo) {
    state = cardSaveEvent(state, { kind: 'edit', draft }).state
    deps.feedback('')
    deps.cancel(timer)
    timer = deps.schedule(() => void flush(), 700)
  }
  /** Resolves once the save in flight, if any, has answered. */
  async function settled() {
    let seen: Promise<void>
    do {
      seen = flushing
      await seen
    } while (seen !== flushing)
  }
  return { edit, flush, settled }
}
