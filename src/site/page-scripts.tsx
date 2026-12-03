/** @jsxImportSource hono/jsx */

/** Load the shared browser script before the region router. */
export function PageScripts() {
  return (
    <>
      <script src="/share.js" defer></script>
      <script src="/components/assets/router.js" type="module"></script>
    </>
  )
}
