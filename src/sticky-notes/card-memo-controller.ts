import { noteFits } from './note-rules'
import type { OpenSheet, SheetResult } from './note-sheet-controller'
import type { ViewerNote } from './viewer-list'

/** What the card says of its memo: that it is kept, or why it is not. */
export type CardSaid =
  | 'savedShort'
  | 'tooLong'
  | 'changeError'
  | 'changeForbidden'
  | 'gone'

/** After so long without a key what is written is kept. */
const PAUSE_MS = 700

/**
 * The memo on the card of the last page (F48-AC124). It is kept by itself, as one note
 * however often one goes on writing, and with a memo that is emptied its note is gone.
 */
export function createCardMemo<Timer>(deps: {
  memo: { get(): string; set(text: string): void }
  /** The note that a page has already, while it holds no more than one (#1670). */
  there(page: number | null): ViewerNote | undefined
  save(sheet: OpenSheet, text: string): Promise<SheetResult>
  /** Deletes a note, and says whether it is gone. */
  remove(note: ViewerNote): Promise<boolean>
  saved(note: ViewerNote): void
  login(): void
  say(what: CardSaid | null): void
  schedule(run: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}) {
  let page: number | null = null
  /** Goes up as the card is out over another page. */
  let opening = 0
  let kept: ViewerNote | null = null
  /** The note of the card, and what was written on it, once it was deleted elsewhere. */
  let taken: { note: ViewerNote; text: string } | null = null
  let pause: Timer | undefined
  let running: Promise<void> | null = null

  function sheet(): OpenSheet {
    return kept
      ? { kind: 'edit', id: kept.id, page: kept.page, was: kept.note }
      : { kind: 'new', page }
  }
  /** `more`: something was kept, and one may have written on meanwhile. */
  type Step = 'more' | 'done' | 'stopped'
  function stop(why: CardSaid): Step {
    deps.say(why)
    return 'stopped'
  }
  async function empty(note: ViewerNote): Promise<Step> {
    kept = null
    if (await deps.remove(note)) return 'more'
    kept = note
    return stop('changeError')
  }
  async function write(text: string): Promise<Step> {
    const [was, mine] = [kept, opening]
    const result = await deps.save(sheet(), text)
    if (mine !== opening) {
      if (result.kind === 'saved') deps.saved(result.note)
      return 'stopped'
    }
    // It was deleted elsewhere while it was on its way.
    if (was && kept !== was) return 'stopped'
    switch (result.kind) {
      case 'saved':
        kept = result.note
        deps.saved(result.note)
        return 'more'
      case 'there':
        // It came while the card was out: the memo goes on after that one.
        kept = result.note
        deps.memo.set(`${kept.note}\n${deps.memo.get()}`)
        return 'more'
      case 'login':
        deps.login()
        return 'stopped'
      case 'gone':
        // What is written on from here is a new note.
        kept = null
        return stop('gone')
      default:
        return stop(
          result.kind === 'forbidden' ? 'changeForbidden' : 'changeError',
        )
    }
  }
  function step(): Step | Promise<Step> {
    const text = deps.memo.get().trim()
    if (text === (kept?.note ?? '').trim()) return 'done'
    if (!noteFits(text)) return stop('tooLong')
    return kept && !text ? empty(kept) : write(text)
  }
  async function drain() {
    let isKept = false
    let last = await step()
    while (last === 'more') {
      isKept = true
      last = await step()
    }
    if (isKept && last === 'done') deps.say('savedShort')
  }
  /** Keeps what is written now, and once at a time: the last of it is what stays. */
  function keep() {
    deps.cancel(pause)
    if (running) return running
    const run = drain().finally(() => {
      if (running === run) running = null
    })
    running = run
    return run
  }

  return {
    /** The card is out over a page. */
    open(at: number | null) {
      // What was written before it went is still being kept: one goes on with that.
      if (running && at === page) return
      page = at
      opening++
      running = null
      taken = null
      kept = deps.there(at) ?? null
      deps.memo.set(kept?.note ?? '')
      deps.say(null)
    },
    written() {
      deps.say(null)
      deps.cancel(pause)
      pause = deps.schedule(() => void keep(), PAUSE_MS)
    },
    keep,
    /**
     * Notes were deleted beside the slides, or are back. The card goes empty with its
     * own, and has it again unless something else was written since.
     */
    follow(isRemoved: (id: string) => boolean) {
      if (kept && isRemoved(kept.id)) {
        deps.cancel(pause)
        taken = { note: kept, text: deps.memo.get() }
        kept = null
        deps.memo.set('')
        deps.say(null)
      } else if (taken && !isRemoved(taken.note.id)) {
        const { note, text } = taken
        taken = null
        if (kept || deps.memo.get()) return
        kept = note
        deps.memo.set(text)
        void keep()
      }
    },
    dispose: () => deps.cancel(pause),
  }
}
