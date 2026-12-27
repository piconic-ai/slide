import { savingInTurn } from '../site/save-in-turn'
import { saveMark } from './mark-client'
import type { ViewerNote } from './viewer-list'

/** What the menu of a note has, from what is wanted most (F48-AC116). */
export type NoteAct = 'edit' | 'mark' | 'copy' | 'remove'
/** What a note says of the last thing that was done with it. */
export type NoteSaid = 'copied' | 'copyFailed' | 'changeError'

/** Does with a note beside the slides what its reader chose from its menu. */
export function createNoteActions(deps: {
  /** The note as the page has it now. */
  find(id: string): ViewerNote | undefined
  showMark(id: string, marked: boolean): void
  /** What is shown is what the service has: nothing more is being saved. */
  settleMark(id: string): void
  edit(note: ViewerNote): void
  remove(note: ViewerNote): void
  /** The memo with where it is from (F48-AC118). */
  quote(note: ViewerNote): string
  say(id: string, what: NoteSaid | null): void
}) {
  const saving = new Map<string, ReturnType<typeof savingInTurn<boolean>>>()

  function mark({ id, marked }: ViewerNote) {
    const next = !marked
    deps.showMark(id, next)
    const running = saving.get(id)
    if (running) return void running.choose(next)
    const turns = savingInTurn(
      marked,
      (to) => saveMark(id, to),
      (kept) => {
        deps.showMark(id, kept)
        deps.say(id, 'changeError')
      },
    )
    saving.set(id, turns)
    void turns.choose(next).then(() => {
      saving.delete(id)
      deps.settleMark(id)
    })
  }

  async function copy(note: ViewerNote) {
    try {
      await navigator.clipboard.writeText(deps.quote(note))
      deps.say(note.id, 'copied')
    } catch {
      deps.say(note.id, 'copyFailed')
    }
  }

  const acts = { edit: deps.edit, mark, copy, remove: deps.remove }
  return {
    act(what: NoteAct, id: string) {
      const note = deps.find(id)
      if (!note) return
      deps.say(id, null)
      void acts[what](note)
    },
    /** The page is being left: what waits for its turn is saved now. */
    leave() {
      for (const turns of saving.values()) turns.leave()
    },
  }
}
