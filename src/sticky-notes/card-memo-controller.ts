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
  /** Deletes the note of a memo that was emptied, if it is still the one it was. */
  remove(note: ViewerNote): Promise<SheetResult>
  saved(note: ViewerNote): void
  /** The service has a memo that nobody knew of here. */
  found(note: ViewerNote): void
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
  /** One has left the memo as it is. An empty one takes its note along only then. */
  let isLeft = false
  /** Why what is written was not kept, the last time. */
  let refused: CardError | null = null
  let pause: Timer | undefined
  let running: Promise<void> | null = null

  /** The same one for as long as one writes on what is to become one note. */
  let fresh: OpenSheet = { kind: 'new', page }
  function sheet(): OpenSheet {
    return kept
      ? { kind: 'edit', id: kept.id, page: kept.page, was: kept.note }
      : fresh
  }
  function lose() {
    kept = null
    fresh = { kind: 'new', page }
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
  /** Another memo is there: what is written goes on after it. */
  function goOnAfter(note: ViewerNote): Step {
    kept = note
    deps.found(note)
    const text = deps.memo.get()
    deps.memo.set(text.trim() ? `${note.note}\n${text}` : note.note)
    return 'again'
  }
  async function empty(note: ViewerNote): Promise<Step> {
    const mine = opening
    const result = await deps.remove(note)
    if (result.kind === 'gone') deps.gone(note.id)
    if (mine !== opening) return 'stopped'
    if (kept !== note) return 'again'
    if (result.kind === 'there') return goOnAfter(result.note)
    if (result.kind !== 'gone') return stop('changeError')
    lose()
    return 'more'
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
        return goOnAfter(result.note)
      case 'login':
        // One who has closed the card is somewhere else, and not to be led away.
        if (!isOut) return stop('changeError')
        deps.login(sheet(), deps.memo.get().trim())
        return 'stopped'
      case 'gone':
        // What is written on from here is a new note. The card may go without that.
        lose()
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
    if (!kept || text) return write(text)
    return isLeft ? empty(kept) : 'stopped'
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
  function run() {
    deps.cancel(pause)
    if (running) return running
    const next = drain().finally(() => {
      if (running === next) running = null
    })
    running = next
    return next
  }
  /** One leaves the memo as it is now. */
  function keep() {
    isLeft = true
    return run()
  }

  function begin(note: ViewerNote | null, text = note?.note ?? '') {
    lose()
    kept = note
    taken = null
    isLost = isLeft = false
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
      isLost = isLeft = false
      deps.say(null)
      deps.cancel(pause)
      pause = deps.schedule(() => void run(), PAUSE_MS)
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
      void run()
    },
    dispose: () => deps.cancel(pause),
  }
}
