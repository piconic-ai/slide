/** @jsxImportSource hono/jsx */
import { href } from '../../dist/name-faces-css.json'

/**
 * The faces of the characters that only names and titles have. A page waits for
 * this sheet, so that a character whose file the browser has kept is drawn once,
 * in its own face, and never first in that of the device (F03-AC296). It stands
 * before the shared sheet, whose rules win for the service's own words
 * (src/site/font-faces.ts).
 */
export const NameFaces = () => <link rel="stylesheet" href={href} />
