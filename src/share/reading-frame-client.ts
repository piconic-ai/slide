/**
 * Points a reading frame at its page, once. Assigning the address again, even
 * the same one, starts another navigation, and iOS Safari records it as a
 * history entry of the frame: after the frame is gone (switching to
 * fullscreen removes it), going back opens that entry as the whole page
 * instead of returning to the viewer.
 */
export function loadReadingFrame(frame: Element, src: string) {
  if (frame.getAttribute('src') !== src) frame.setAttribute('src', src)
}
