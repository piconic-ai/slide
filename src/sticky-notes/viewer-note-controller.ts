import { cardSaveEvent, freshCard, type Memo } from './end-card'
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
) {
  let state = freshCard(page)
  let timer: Timer | undefined
  async function flush() {
    deps.cancel(timer)
    let step = cardSaveEvent(state, { kind: 'flush' })
    while (true) {
      state = step.state
      const { action } = step
      if (action.kind === 'error') deps.feedback('tooLong')
      if (action.kind !== 'create' && action.kind !== 'update') return
      const sent = state.draft
      const result = await deps.write(action)
      if (result.kind !== 'saved') {
        state = cardSaveEvent(state, {
          kind: result.kind === 'gone' ? 'gone' : 'failed',
        }).state
        if (result.kind === 'login') deps.login()
        else deps.feedback(result.kind === 'failed' ? 'error' : result.kind)
        return
      }
      step = cardSaveEvent(state, {
        kind: 'saved',
        value: { ...sent, id: result.id },
      })
      deps.saved()
      if (step.action.kind === 'none') deps.feedback('savedShort')
    }
  }
  function edit(draft: Memo) {
    state = cardSaveEvent(state, { kind: 'edit', draft }).state
    deps.feedback('')
    deps.cancel(timer)
    timer = deps.schedule(() => void flush(), 700)
  }
  return { edit, flush }
}
