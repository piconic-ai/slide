/** @jsxImportSource hono/jsx */
import { href } from '../../dist/name-faces-css.json'

/**
 * The faces of the characters that only names and titles have. Linked for
 * print, the sheet holds back neither the page nor its scripts, and
 * public/share.js hands it to the screen; until then such a character shows
 * in the face of the device. Without scripts the page waits for it. It stands
 * before the shared sheet, whose rules win for the service's own words
 * (src/site/font-faces.ts).
 */
export function NameFaces() {
  return (
    <>
      <link rel="stylesheet" href={href} media="print" data-name-faces="" />
      <noscript>
        <link rel="stylesheet" href={href} />
      </noscript>
    </>
  )
}
