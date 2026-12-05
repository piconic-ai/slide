// What a connection may do. Pure.

// A grant keeps the permissions shown when the author allowed it (RFC 6749, 3.3).
export const DEFAULT_SCOPES = [
  'slides:upload',
  'slides:export',
  'communities:external-talks',
] as const
export const SCOPES = [...DEFAULT_SCOPES, 'slides:publish'] as const
export type Scope = (typeof SCOPES)[number]

/** The scope every connection had before the export tools (docs/dev/f35-agent-export.md). */
export const UPLOAD_SCOPE: Scope = 'slides:upload'
export const EXPORT_SCOPE: Scope = 'slides:export'

/** A list of scopes as the space-separated text OAuth and D1 carry. */
export const scopeText = (scopes: readonly Scope[]): string => scopes.join(' ')

/**
 * The scopes in stored text. A word this version does not know is dropped,
 * so a row written by a later version grants no more than is known here.
 */
export function parseScopes(text: string): readonly Scope[] {
  const words = new Set(text.split(' '))
  return SCOPES.filter((scope) => words.has(scope))
}

/** Whether the scopes allow reading slides and articles out. */
export const canExport = (scopes: readonly Scope[]): boolean =>
  scopes.includes(EXPORT_SCOPE)
