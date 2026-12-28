/**
 * The `Tooltip` of a page that is only written by the server: a link or a button without
 * a script of its own. It has no key, which would need one.
 */
export function PageTooltip({ words }: { words: string }) {
  return (
    <span className="tooltip" aria-hidden="true">
      {words}
    </span>
  )
}
