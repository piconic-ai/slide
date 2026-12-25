/** @jsxImportSource hono/jsx */
import { href } from '../../dist/name-faces-css.json'

/**
 * The faces of the characters that only names and titles have. It stands at
 * the end of the body, so that the page above it is drawn without waiting;
 * until it comes, such a character shows in the face of the device.
 */
export function NameFaces() {
  return <link rel="stylesheet" href={href} fetchpriority="low" />
}
