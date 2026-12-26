/** @jsxImportSource hono/jsx */
import { src } from '../../dist/opened-slide.json'

/**
 * What shows the cover of a slide that was opened from a list, until the slides
 * are there (opened-slide-client.ts). It is run before the first picture of the
 * page, which waits for the stylesheet anyway.
 */
export const openedSlideScript = (
  <script type="module" blocking="render" src={src}></script>
)
