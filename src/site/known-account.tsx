/** @jsxImportSource hono/jsx */
import { src } from '../../dist/known-account.json'

/**
 * What draws the account that the browser knows (known-account-client.ts). It is run
 * before the page is read on, and stands ahead of the stylesheet, which it would wait for.
 */
export const knownAccountScript = () => <script src={src}></script>
