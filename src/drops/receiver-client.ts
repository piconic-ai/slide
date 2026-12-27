import type { Lang } from '../site/i18n'
import type { Remembered } from './attempt'
import {
  askSession,
  getDropDestination,
  hand,
  mark,
  request,
  returned,
  signedIn,
  stash,
  titleOf,
  wait,
  wasNotCarried,
} from './browser-client'
import { isContinuing } from './stash'
import type { DropTarget, SendResult } from './send'
import { dropText, failureMessage, refusalMessage } from './text'

type Help = Readonly<{ href: string; label: string }>
type Refusal = Readonly<{ message: string; help: Help | null }>
export type DropView =
  | { kind: 'idle'; refusal?: Refusal }
  | {
      kind: 'receiving'
      file: File
      progress?: { received: number; total: number }
    }
  | { kind: 'picked'; file: File; attempt: string; token: string }
  | { kind: 'retry'; file: File; attempt: string; refusal: Refusal }

export function receiveDrops(
  lang: Lang,
  target: DropTarget,
  keeps: boolean,
  signal: AbortSignal,
  update: (next: DropView) => void,
  /** Goes to the page of what was received. */
  leave: (path: string) => void,
  refreshVisitor = false,
) {
  const words = dropText(lang)
  let remembered: Remembered | null = null
  let visitor = keeps
    ? refreshVisitor
      ? askSession()
      : signedIn()
    : Promise.resolve(true)
  let selection = 0
  let busy = false
  const show = (view: DropView) => {
    if (!signal.aborted) update(view)
  }
  const refuse = (message: string, help: Help | null = null) =>
    show({ kind: 'idle', refusal: { message, help } })
  const picked = (file: File, attempt: string) =>
    show({ kind: 'picked', file, attempt, token: crypto.randomUUID() })
  async function hold(file: File, attempt: string) {
    try {
      await stash.write({ file, attempt, storedAt: Date.now() })
      picked(file, attempt)
    } catch {
      refuse(words.notKept)
    }
  }
  const failed = async (
    file: File,
    given: string | undefined,
    result: Extract<SendResult, { ok: false }>,
  ) => {
    const { failureHelp } = await import('./browser')
    const refusal = {
      message: failureMessage(result, lang),
      help: failureHelp(result, lang),
    }
    if (given && result.resumable)
      show({ kind: 'retry', file, attempt: given, refusal })
    else show({ kind: 'idle', refusal })
  }
  async function send(file: File, given?: string, clearKept = keeps) {
    if (busy || signal.aborted) return
    busy = true
    show({ kind: 'receiving', file })
    try {
      const flow = await import('./browser')
      signal.throwIfAborted()
      const plan = await flow.prepareDrop(
        file,
        async () => new Uint8Array(await file.arrayBuffer()),
      )
      signal.throwIfAborted()
      if (!plan.ok)
        return refuse(
          refusalMessage(plan.refusal, lang),
          flow.refusalHelp(plan.refusal, lang),
        )
      const key = flow.planKey(plan.files)
      const attempt =
        given ?? flow.attemptFor(remembered, key, () => crypto.randomUUID())
      if ((await visitor) === null) visitor = askSession()
      const visiting = await visitor
      signal.throwIfAborted()
      if (visiting === null) return refuse(words.visitorUnknown)
      if (!visiting) return await hold(file, attempt)
      if (clearKept) await stash.clear()
      signal.throwIfAborted()
      const index = plan.files.find(({ path }) => path === 'index.html')
      const onProgress = (received: number, total: number) =>
        show({ kind: 'receiving', file, progress: { received, total } })
      onProgress(0, plan.files.length)
      const result = await flow.sendDrop({
        request: (path, init) => request(path, init, signal),
        wait: async (ms) => {
          signal.throwIfAborted()
          await wait(ms)
          signal.throwIfAborted()
        },
        target,
        attempt,
        files: plan.files,
        name: {
          fileName: file.name.slice(0, 1000),
          title: index ? titleOf(index.bytes).slice(0, 1000) : '',
        },
        onProgress,
      })
      signal.throwIfAborted()
      remembered = flow.rememberAfter(result, key, attempt)
      if (result.ok) return leave(getDropDestination(result, target))
      if (keeps && result.reason === 'sign_in') return await hold(file, attempt)
      await failed(file, given, result)
    } catch {
      if (!signal.aborted)
        await failed(file, given, {
          ok: false,
          reason: 'failed',
          resumable: true,
        })
    } finally {
      busy = false
    }
  }
  async function take(files: readonly File[]) {
    if (busy || signal.aborted || !files.length) return
    const current = ++selection
    if (files.length === 1) return send(files[0]!)
    const { refusalHelp } = await import('./browser')
    if (current !== selection) return
    const refusal = { reason: 'unsupported_kind' } as const
    refuse(refusalMessage(refusal, lang), refusalHelp(refusal, lang))
  }
  /**
   * Dropped on the top page a moment ago, files are taken as if here. Like any
   * new selection, they come before a file kept from earlier.
   */
  async function arrive() {
    const handed = await hand.take()
    if (selection !== 0) return
    if (handed) void take(handed)
    else if (wasNotCarried()) {
      // They were a selection too, only that nothing came of it.
      selection += 1
      refuse(words.notCarried)
    }
  }
  return {
    files: take,
    send,
    async restore(onVisitor: (signed: boolean) => void) {
      if (!keeps) return
      await arrive()
      const answer = await visitor
      if (signal.aborted) return
      if (answer !== null) onVisitor(answer)
      // Once someone is signed in, a file kept before is not left for the next
      // visitor, whatever becomes of a new selection.
      const kept = await stash.read(() => answer === true && !signal.aborted)
      if (signal.aborted) return
      if (answer === null) {
        if (kept && selection === 0) refuse(words.keptUnknown)
        return
      }
      const back = returned()
      const left = mark.take()
      // A new selection belongs to this visit and supersedes any pending restore.
      if (!kept || selection !== 0) return
      if (!answer) return picked(kept.file, kept.attempt)
      if (isContinuing(left, kept, back, Date.now()))
        await send(kept.file, kept.attempt, false)
    },
  }
}
