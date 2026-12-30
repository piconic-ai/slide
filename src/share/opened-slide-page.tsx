/** @jsxImportSource hono/jsx */
import { raw } from 'hono/html'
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

/** The title of the slides: the last of what their page begins with. */
export const SLIDE_TITLE = 'slide-title'

/**
 * Has the browser draw nothing of the page before its title is read. Until then
 * the page over the list stays, which looks the same; what came first of this one
 * would be a white screen with a logo (F53-AC17). A browser that does not know it
 * draws what it has. Hono's own link leaves `blocking` out.
 */
export const wholeBeginning = () =>
  raw(`<link rel="expect" href="#${SLIDE_TITLE}" blocking="render"/>`)
