/** Safari has taken notice by then. */
const A_MOMENT = 300

let timer: ReturnType<typeof setTimeout> | undefined

/**
 * Safari on a phone paints what is around the window (behind the clock, behind its bar at
 * the lower edge, and on both sides of a phone that is held sideways) with what is held at
 * the edges of the window, and leaves it so until it finds something else there. It finds
 * nothing in slides that fill the window: the white of the page before stayed around them.
 * So the black they lie on is held at the edges for a moment as they come, and the ground
 * of the page as they go (`.window-edges`, viewer-style.ts).
 */
export function holdAtEdges(ground: 'stage' | 'page') {
  const edges = document.querySelector<HTMLElement>('.window-edges')
  if (!edges) return
  edges.dataset.ground = ground
  edges.hidden = false
  clearTimeout(timer)
  timer = setTimeout(() => {
    edges.hidden = true
  }, A_MOMENT)
}
