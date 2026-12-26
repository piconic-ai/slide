/** @jsxImportSource hono/jsx */
import { src } from '../../dist/opened-slide.json'

/**
 * What shows the cover of a slide that was opened from a list, until the slides
 * are there (opened-slide-client.ts). On the page of a slide that a page of ours
 * leads to, it is run before the page is read on, so that no picture is drawn
 * without the cover. Any other page only has it at hand for the next one, and
 * waits for nothing.
 */
export const openedSlideScript = (now: boolean) => (
  <script src={src} defer={!now}></script>
)
