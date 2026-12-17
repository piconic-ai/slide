export type Box = {
  slot: number
  top: number
  bottom: number
  phase: 'idle' | 'loading' | 'loaded' | 'failed'
}

type FramePlan = { remove: number[]; start: number[]; queued: number[] }

export function proximity(
  { top, bottom }: Pick<Box, 'top' | 'bottom'>,
  height: number,
) {
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top)
    return null
  return {
    visible: bottom > 0 && top < height,
    distance: Math.max(0, -bottom, top - height),
  }
}

export function articleFrameWindow(
  boxes: readonly Box[],
  viewportHeight: number,
): FramePlan {
  if (!Number.isFinite(viewportHeight) || viewportHeight <= 0)
    return { remove: [], start: [], queued: [] }

  const remove: number[] = []
  const candidates: { slot: number; visible: boolean; distance: number }[] = []
  let loading = 0
  for (const box of boxes) {
    const position = proximity(box, viewportHeight)
    if (position && position.distance > viewportHeight) {
      if (box.phase !== 'idle') remove.push(box.slot)
      continue
    }
    // An unmeasurable frame still owns its loading slot.
    if (box.phase === 'loading') loading++
    if (position && box.phase === 'idle')
      candidates.push({ slot: box.slot, ...position })
  }
  // Stable sort preserves document order even for repeated pages.
  candidates.sort(
    (a, b) => Number(b.visible) - Number(a.visible) || a.distance - b.distance,
  )
  const slots = candidates.map(({ slot }) => slot)
  const available = Math.max(0, 2 - loading)
  return {
    remove,
    start: slots.slice(0, available),
    queued: slots.slice(available),
  }
}
