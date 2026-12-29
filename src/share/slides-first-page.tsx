/** @jsxImportSource hono/jsx */
import { src } from '../../dist/slides-first.json'

/** Read the notes fragment before opened-slide removes it and before the first paint. */
export const slidesFirstScript = () => <script src={src}></script>
