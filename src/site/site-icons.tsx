/** @jsxImportSource hono/jsx */

/**
 * The mark for a browser's tab and for the home screen of a phone. Safari
 * does not draw an SVG in a tab, so it takes the ICO.
 */
export function SiteIcons() {
  return (
    <>
      <link rel="icon" href="/favicon.ico" sizes="32x32" />
      <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    </>
  )
}
