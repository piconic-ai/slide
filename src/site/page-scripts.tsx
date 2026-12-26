/** @jsxImportSource hono/jsx */

import { openedSlideScript } from '../share/opened-slide-page'

/** Load the shared browser script before the region router. */
export function PageScripts(props: { opened?: boolean }) {
  return (
    <>
      <script src="/share.js" defer></script>
      <script src="/components/assets/router.js" type="module"></script>
      {!props.opened && openedSlideScript(false)}
    </>
  )
}
