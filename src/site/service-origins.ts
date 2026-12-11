/** Where each of the service's hosts is configured. */
export type ServiceOriginConfig = {
  PUBLIC_ORIGIN: string
  CONTENT_ORIGIN: string
  OPERATOR_ORIGIN?: string
}

/**
 * The service's own origins: the public site, the authors' file host and,
 * where it is configured, the operator host. An external URL on one of them
 * or on a subdomain of one is never fetched or framed (F47-AC60), so a page
 * the service reads on an author's behalf cannot point it back at itself.
 */
export function serviceOrigins(config: ServiceOriginConfig): readonly string[] {
  // The public and content origins are always listed, even when blank: an
  // origin that cannot be read makes the guard refuse everything. Only the
  // operator host is optional.
  const operator = config.OPERATOR_ORIGIN?.trim()
  return [
    config.PUBLIC_ORIGIN,
    config.CONTENT_ORIGIN,
    ...(operator ? [operator] : []),
  ]
}
