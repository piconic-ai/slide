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
  return [config.PUBLIC_ORIGIN, config.CONTENT_ORIGIN, config.OPERATOR_ORIGIN]
    .map((origin) => origin?.trim() ?? '')
    .filter((origin) => origin !== '')
}
