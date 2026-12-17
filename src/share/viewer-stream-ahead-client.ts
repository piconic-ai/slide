import { TEXT_MESSAGE } from '../pages/translation'
import { classifySentences, type Pending } from './viewer-translation'
import type { ViewerTranslationOptions } from './viewer-translation-client'
import { aheadRequests, pagesToPrefetch } from './viewer-translation-prefetch'

const TEXT_WAIT_MS = 3000

type Round = {
  current: Pending
  live: () => boolean
  waiting: Map<string, Pending>
  ready: Map<number, () => void>
  released: boolean
}

export function createStreamAhead(options: ViewerTranslationOptions) {
  const { source } = options
  const subscriptions = new Map<number, AbortController>()
  let round: Round | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function leave(page: number) {
    subscriptions.get(page)?.abort()
    subscriptions.delete(page)
  }

  function stop() {
    clearTimeout(timer)
    round = undefined
    for (const page of subscriptions.keys()) leave(page)
  }

  function start(current: Pending, total: number | null, live: () => boolean) {
    clearTimeout(timer)
    const pages = pagesToPrefetch(current.page, total)
    const ahead = aheadRequests(
      current,
      total,
      pages.map((page) => ({ page, id: crypto.randomUUID() })),
    )
    for (const page of subscriptions.keys())
      if (page !== current.page && !pages.includes(page)) leave(page)
    const waiting = new Map<string, Pending>()
    for (const item of ahead) {
      const id = item.id.toLowerCase()
      waiting.set(id, { id, page: item.page })
    }
    round = { current, live, waiting, ready: new Map(), released: false }
    if (!ahead.length) return
    timer = setTimeout(() => {
      for (const { page } of waiting.values()) leave(page)
      waiting.clear()
    }, TEXT_WAIT_MS)
    return { basePage: current.page, ahead }
  }

  function collect(mine: Round, data: unknown) {
    if (!data || typeof data !== 'object' || !('id' in data)) return false
    if (typeof data.id !== 'string') return false
    const id = data.id.toLowerCase()
    const question = mine.waiting.get(id)
    if (!question) return false
    const result = classifySentences({ ...data, id }, question, options)
    if (result.kind === 'unrelated') return false
    mine.waiting.delete(id)
    const { page } = question
    if (result.kind !== 'send') {
      leave(page)
      return true
    }
    const send = () => {
      const { texts, normalized } = result
      const controller = new AbortController()
      if (source.answered(texts) === undefined)
        void source.page(page, texts, 'near', {
          normalized,
          signal: controller.signal,
          // A new round can retain this subscription until its reply arrives.
          beforeSend: () =>
            subscriptions.get(page) === controller && mine.live(),
        })
      // Join a pending column before detaching the previous subscriber.
      leave(page)
      subscriptions.set(page, controller)
    }
    if (mine.released) send()
    else mine.ready.set(page, send)
    return true
  }

  function receive(data: unknown) {
    return round?.live() && collect(round, data)
  }

  function release(current: Pending, data: unknown) {
    const mine = round
    if (!mine || mine.current !== current || !mine.live()) return
    if (
      data &&
      typeof data === 'object' &&
      'ahead' in data &&
      Array.isArray(data.ahead)
    ) {
      for (const item of data.ahead.slice(0, 2))
        collect(mine, { ...item, type: TEXT_MESSAGE })
    }
    // The current call has already joined or promoted the matching column.
    leave(current.page)
    mine.released = true
    for (const page of [...mine.ready.keys()].sort((a, b) => a - b))
      mine.ready.get(page)!()
    mine.ready.clear()
  }

  return { start, receive, release, stop }
}
