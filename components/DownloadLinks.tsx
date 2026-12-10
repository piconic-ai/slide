import type { DownloadLink } from '../src/site/download-links'
export function DownloadLinks(props: { links: readonly DownloadLink[] }) {
  return (
    <ul className="download-links" role="list">
      {props.links.map((link) => (
        <li key={link.href}>
          <a href={link.href} data-bf-router="false">
            {link.label}
          </a>
        </li>
      ))}
    </ul>
  )
}
