import { routeOf } from '@/zero/shared'
import { LEGAL_TEXT_KINDS, LEGAL_TEXT_PATHS } from '../legal/documents'

/** Public address that forwards inquiries to the operators (F17-AC24). */
export const CONTACT_ADDRESS = 'contact@slide.community'
export const legalKinds = [...LEGAL_TEXT_KINDS, 'contact'] as const
export type LegalKind = (typeof legalKinds)[number]
export const legalPath = (kind: LegalKind): string =>
  kind === 'contact' ? routeOf('GET /contact') : LEGAL_TEXT_PATHS[kind]
