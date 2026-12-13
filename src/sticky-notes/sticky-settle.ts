const SETTLE_EVENT = 'sticky-note-settle'
type SettleRequest = CustomEvent<{ waits: Promise<void>[] }>

/** Wait for every save reported by this viewer. */
export async function requestSettled(target: EventTarget): Promise<void> {
  const waits: Promise<void>[] = []
  target.dispatchEvent(new CustomEvent(SETTLE_EVENT, { detail: { waits } }))
  await Promise.allSettled(waits)
}

/** Register a save responder and return its unsubscribe function. */
export function answerSettled(
  target: EventTarget,
  settled: () => Promise<void>,
) {
  const listener = (event: Event) =>
    (event as SettleRequest).detail.waits.push(settled())
  target.addEventListener(SETTLE_EVENT, listener)
  return () => target.removeEventListener(SETTLE_EVENT, listener)
}
