/**
 * The hosts under the content origin. The setting names one origin, and each version of
 * a deck has its own under it: `https://d-<id>.slideusercontent.example`. Another Worker
 * may share the domain. Its setting has a star where the name of a version goes, before
 * what all of its hosts end with: `https://*-preview.slideusercontent.example`.
 *
 * This file reaches the browser and reads nothing. It goes by the text of the setting:
 * Chromium makes `%2A` of a star in the host of a URL.
 */
type ContentBase = Readonly<{ protocol: string; host: string }>

/** What follows the name of a version in its host, with the port. */
export const hostEnding = ({ host }: Pick<ContentBase, 'host'>) =>
  host.startsWith('*') ? host.slice(1) : `.${host}`

/** The domain that the hosts of all versions are under, with the port. */
export const contentDomain = (base: Pick<ContentBase, 'host'>) => {
  const ending = hostEnding(base)
  return ending.slice(ending.indexOf('.') + 1)
}

/** The origins of all versions, as a policy names them: it knows a star alone. */
export const everyVersion = (base: ContentBase) =>
  `${base.protocol}//*.${contentDomain(base)}`
