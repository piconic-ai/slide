import { noteFits } from './note-rules'
import type { LeftMemo, OpenSheet, SheetResult } from './note-sheet-controller'
import type { ViewerNote } from './viewer-list'

type CardError = 'tooLong' | 'changeError' | 'changeForbidden' | 'gone'
/** What the card says of its memo: that it is kept, or why it is not. */
export type CardSaid = 'savedShort' | CardError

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
  /** A note as it is by now, if it is still there. */
  now(id: string): ViewerNote | undefined
  save(sheet: OpenSheet, text: string): Promise<SheetResult>
  /** Deletes a note, and says whether it is gone. */
  remove(note: ViewerNote): Promise<boolean>
  saved(note: ViewerNote): void
  /** The service does not know the note any more. */
  gone(id: string): void
  /** What is written is not kept, and the card is not there to say so. */
  left(memo: LeftMemo): void
  /** The session has ended, and what is written is to be there after signing in. */
  login(sheet: OpenSheet, text: string): void
  say(what: CardSaid | null): void
  schedule(run: () => void, delay: number): Timer
  cancel(timer: Timer | undefined): void
}) {
  let page: number | null = null
  /** Goes up as the card is out over another page. */
  let opening = 0
  let isOut = false
  let kept: ViewerNote | null = null
  /** The note of the card, and what was written on it, once it was deleted elsewhere. */
  let taken: { note: ViewerNote; text: string; isKept: boolean } | null = null
  /** The service has no note for the memo any more, and nothing was written since. */
  let isLost = false
  /** Why what is written was not kept, the last time. */
  let refused: CardError | null = null
  let pause: Timer | undefined
  let running: Promise<void> | null = null

  function sheet(): OpenSheet {
    return kept
      ? { kind: 'edit', id: kept.id, page: kept.page, was: kept.note }
      : { kind: 'new', page }
  }
  /**
   * `more`: something was kept, and one may have written on meanwhile. `again`: it came
   * to nothing, and what is written now is to be looked at anew.
   */
  type Step = 'more' | 'again' | 'done' | 'stopped'
  function stop(why: CardError): Step {
    refused = why
    deps.say(why)
    return 'stopped'
  }
  async function empty(note: ViewerNote): Promise<Step> {
    const mine = opening
    kept = null
    const isGone = await deps.remove(note)
    if (mine !== opening) return 'stopped'
    if (isGone) return 'more'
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
    if (was && kept !== was) return 'again'
    switch (result.kind) {
      case 'saved':
        kept = result.note
        deps.saved(result.note)
        return 'more'
      case 'there':
        // It came while the card was out: the memo goes on after that one.
        kept = result.note
        deps.memo.set(`${kept.note}\n${deps.memo.get()}`)
        return 'again'
      case 'login':
        // One who has closed the card is somewhere else, and not to be led away.
        if (!isOut) return stop('changeError')
        deps.login(sheet(), deps.memo.get().trim())
        return 'stopped'
      case 'gone':
        // What is written on from here is a new note. The card may go without that.
        kept = null
        isLost = true
        if (was) deps.gone(was.id)
        return stop('gone')
      default:
        return stop(
          result.kind === 'forbidden' ? 'changeForbidden' : 'changeError',
        )
    }
  }
  /** Whether the service has what is on the card. */
  const isKept = () => deps.memo.get().trim() === (kept?.note ?? '').trim()
  function step(): Step | Promise<Step> {
    if (isLost) return 'stopped'
    if (isKept()) return 'done'
    const text = deps.memo.get().trim()
    if (!noteFits(text)) return stop('tooLong')
    return kept && !text ? empty(kept) : write(text)
  }
  async function drain() {
    let isKept = false
    let last = await step()
    while (last === 'more' || last === 'again') {
      isKept ||= last === 'more'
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

  function begin(note: ViewerNote | null, text = note?.note ?? '') {
    kept = note
    taken = null
    isLost = false
    deps.memo.set(text)
    deps.say(null)
  }
  /** Shows the note that the card is for by now. */
  function catchUp(back: ViewerNote | null) {
    const own = kept ?? back
    const now = (own && deps.now(own.id)) ?? deps.there(page) ?? null
    if (now?.id !== kept?.id || now?.note !== kept?.note) begin(now)
  }

  return {
    /** The card is out over a page. */
    open(at: number | null) {
      isOut = true
      // What was written before it went is still being kept: one goes on with that.
      if (running && at === page) return
      page = at
      opening++
      running = null
      begin(deps.there(at) ?? null)
    },
    /** The card goes, and what is written on it is kept now, or goes on the sheet. */
    async close() {
      isOut = false
      // That its note is gone was said while the card was there.
      if (isLost) return
      const mine = opening
      refused = null
      await keep()
      if (!refused || mine !== opening || isOut) return
      const [why, text] = [refused, deps.memo.get().trim()]
      // The card may have been out and closed once more meanwhile.
      refused = null
      if (text) deps.left({ sheet: sheet(), text, why })
    },
    written() {
      isLost = false
      deps.say(null)
      deps.cancel(pause)
      pause = deps.schedule(() => void keep(), PAUSE_MS)
    },
    keep,
    /**
     * The notes beside the slides are others by now. The card goes empty with its own
     * when that is deleted, and has it again unless something else was written since.
     * One that is closed has no say in it, and asks for the note when it is out again.
     */
    follow(isRemoved: (id: string) => boolean) {
      if (!isOut) return
      if (kept && isRemoved(kept.id)) {
        deps.cancel(pause)
        const text = deps.memo.get()
        // To empty the memo was to delete the note as well.
        const had = { note: kept, text, isKept: isKept() || !text.trim() }
        begin(null)
        taken = had
        return
      }
      // What was written here and is not kept, or is on its way, stays.
      if (kept ? running || !isKept() : deps.memo.get()) return
      const back = taken && !isRemoved(taken.note.id) ? taken : null
      if (!back || back.isKept) return catchUp(back?.note ?? null)
      // What was written on it goes on as a change of the memo it was written on. The
      // service says so if that is another one by now (F48-AC140).
      begin(back.note, back.text)
      void keep()
    },
    dispose: () => deps.cancel(pause),
  }
}
