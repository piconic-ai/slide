/** @jsxImportSource hono/jsx */

/**
 * One thing a person can take with them: what it is, said in their language
 * and with its file type in parentheses ("Published version (zip)"), and
 * where it comes from. The work that fills a download place builds these.
 */
export type DownloadLink = Readonly<{ label: string; href: string }>

/**
 * Let the browser save an attachment or show the service’s HTML refusal.
 */
export const downloadLinks = (links: readonly DownloadLink[]) =>
  links.length === 0 ? (
    ''
  ) : (
    <ul class="download-links" role="list">
      {links.map((link) => (
        <li>
          <a href={link.href} data-bf-router="false">
            {link.label}
          </a>
        </li>
      ))}
    </ul>
  )
